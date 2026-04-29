"""
Oracle Environment Manager
Flask backend
"""
import os
import time
import json
from contextlib import contextmanager
from datetime import datetime

import oracledb
from flask import Flask, jsonify, render_template, request, abort
from dotenv import load_dotenv

load_dotenv()

ORACLE_DRIVER_MODE = os.getenv("ORACLE_DRIVER_MODE", "thin").strip().lower()
ORACLE_CLIENT_LIB_DIR = os.getenv("ORACLE_CLIENT_LIB_DIR", "").strip()

if ORACLE_DRIVER_MODE == "thick":
    init_kwargs = {}
    if ORACLE_CLIENT_LIB_DIR:
        init_kwargs["lib_dir"] = ORACLE_CLIENT_LIB_DIR
    oracledb.init_oracle_client(**init_kwargs)

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "dev-key-change-me")

# ─────────────────────────────────────────────────────────────
# Registry connection helpers
# ─────────────────────────────────────────────────────────────

REGISTRY_DSN = oracledb.makedsn(
    os.getenv("REGISTRY_HOST", "localhost"),
    int(os.getenv("REGISTRY_PORT", 1521)),
    service_name=os.getenv("REGISTRY_SERVICE", "ENVMGR"),
)
REGISTRY_USER = os.getenv("REGISTRY_USER", "envmgr")
REGISTRY_PASSWORD = os.getenv("REGISTRY_PASSWORD", "")
QUERY_TIMEOUT = int(os.getenv("CUSTOMER_QUERY_TIMEOUT", 30))


@contextmanager
def registry_conn():
    """Yield a connection to the registry PDB."""
    conn = oracledb.connect(
        user=REGISTRY_USER,
        password=REGISTRY_PASSWORD,
        dsn=REGISTRY_DSN,
    )
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def customer_conn(env: dict):
    """Yield a connection to a customer PDB using credentials from the registry."""
    dsn = oracledb.makedsn(
        env["db_host"],
        int(env["db_port"]),
        service_name=env["service_name"],
    )
    conn = oracledb.connect(
        user=env["db_username"],
        password=env["db_password"],
        dsn=dsn,
    )
    conn.callTimeout = QUERY_TIMEOUT * 1000  # milliseconds
    try:
        yield conn
    finally:
        conn.close()


# ─────────────────────────────────────────────────────────────
# Registry data helpers
# ─────────────────────────────────────────────────────────────

def get_env_by_id(env_id: int) -> dict | None:
    with registry_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT env_id, customer_name, env_name, env_type,
                       db_host, db_port, service_name, pdb_name,
                       db_username, db_password,
                       description, tags, is_active,
                       TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS created_at,
                       TO_CHAR(updated_at, 'YYYY-MM-DD HH24:MI') AS updated_at
                  FROM environments
                 WHERE env_id = :1
                """,
                [env_id],
            )
            row = cur.fetchone()
            if row is None:
                return None
            cols = [d[0].lower() for d in cur.description]
            return dict(zip(cols, row))


def row_to_dict(cursor, row) -> dict:
    cols = [d[0].lower() for d in cursor.description]
    return dict(zip(cols, row))


def rows_to_list(cursor) -> list[dict]:
    cols = [d[0].lower() for d in cursor.description]
    return [dict(zip(cols, row)) for row in cursor.fetchall()]


# ─────────────────────────────────────────────────────────────
# PDB lifecycle helpers
# ─────────────────────────────────────────────────────────────

def run_lifecycle(env: dict, action: str) -> dict:
    """
    Run a PDB lifecycle command against the CDB that hosts the customer PDB.
    Requires a DBA/SYSDBA connection on the CDB root, not the PDB itself.
    The connection is made to the same host/port but to the CDB service
    (we use pdb_name to build the ALTER statement).
    """
    pdb = env.get("pdb_name") or env["service_name"]

    if action == "open":
        ddl = f"ALTER PLUGGABLE DATABASE {pdb} OPEN"
    elif action == "open_restricted":
        ddl = f"ALTER PLUGGABLE DATABASE {pdb} OPEN RESTRICTED"
    elif action == "close":
        ddl = f"ALTER PLUGGABLE DATABASE {pdb} CLOSE IMMEDIATE"
    elif action == "status":
        return run_sql_on_customer(
            env,
            "SELECT name, open_mode, restricted, con_id FROM v$pdbs",
        )
    else:
        return {"error": f"Unknown lifecycle action: {action}"}

    start = time.time()
    try:
        with customer_conn(env) as conn:
            with conn.cursor() as cur:
                cur.execute(ddl)
        elapsed = int((time.time() - start) * 1000)
        return {"message": f"Executed: {ddl}", "duration_ms": elapsed}
    except oracledb.DatabaseError as exc:
        return {"error": str(exc)}


def run_sql_on_customer(env: dict, sql: str) -> dict:
    """Execute a SELECT query on a customer PDB and return rows as dicts."""
    start = time.time()
    try:
        with customer_conn(env) as conn:
            with conn.cursor() as cur:
                cur.execute(sql)
                cols = [d[0] for d in cur.description]
                rows = cur.fetchmany(200)   # cap at 200 rows for safety
                elapsed = int((time.time() - start) * 1000)
                return {
                    "columns": cols,
                    "rows": [list(r) for r in rows],
                    "row_count": len(rows),
                    "duration_ms": elapsed,
                }
    except oracledb.DatabaseError as exc:
        return {"error": str(exc)}


def write_log(env_id: int, cmd_id: int | None, ad_hoc_sql: str | None,
              status: str, output: str, error: str | None, duration_ms: int):
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO command_log
                        (env_id, cmd_id, ad_hoc_sql, status, output, error_detail, duration_ms)
                    VALUES (:1, :2, :3, :4, :5, :6, :7)
                    """,
                    [env_id, cmd_id, ad_hoc_sql, status,
                     output[:4000] if output else None,
                     error, duration_ms],
                )
                conn.commit()
    except Exception:
        pass  # never let logging break the response


# ─────────────────────────────────────────────────────────────
# Routes – UI
# ─────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


# ─────────────────────────────────────────────────────────────
# Routes – Environments CRUD
# ─────────────────────────────────────────────────────────────

@app.route("/api/environments", methods=["GET"])
def list_environments():
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT env_id, customer_name, env_name, env_type,
                           db_host, db_port, service_name, pdb_name,
                           db_username,
                           description, tags, is_active,
                           TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS created_at,
                           TO_CHAR(updated_at, 'YYYY-MM-DD HH24:MI') AS updated_at
                      FROM environments
                     ORDER BY customer_name, env_type, env_name
                    """
                )
                envs = rows_to_list(cur)
        return jsonify(envs)
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/api/environments/<int:env_id>", methods=["GET"])
def get_environment(env_id):
    env = get_env_by_id(env_id)
    if env is None:
        abort(404)
    env.pop("db_password", None)  # never send password to frontend
    return jsonify(env)


@app.route("/api/environments", methods=["POST"])
def create_environment():
    data = request.get_json(force=True)
    required = ["customer_name", "env_name", "db_host", "db_port",
                "service_name", "db_username", "db_password"]
    missing = [f for f in required if not data.get(f)]
    if missing:
        return jsonify({"error": f"Missing fields: {', '.join(missing)}"}), 400

    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                var = cur.var(oracledb.NUMBER)
                cur.execute(
                    """
                    INSERT INTO environments
                        (customer_name, env_name, env_type, db_host, db_port,
                         service_name, pdb_name, db_username, db_password,
                         description, tags, is_active)
                    VALUES (:1,:2,:3,:4,:5,:6,:7,:8,:9,:10,:11,:12)
                    RETURNING env_id INTO :13
                    """,
                    [
                        data["customer_name"], data["env_name"],
                        data.get("env_type", "production"),
                        data["db_host"], int(data["db_port"]),
                        data["service_name"], data.get("pdb_name"),
                        data["db_username"], data["db_password"],
                        data.get("description"), data.get("tags"),
                        1, var,
                    ],
                )
                conn.commit()
                new_id = var.getvalue()[0]
        return jsonify({"env_id": int(new_id)}), 201
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/api/environments/<int:env_id>", methods=["PUT"])
def update_environment(env_id):
    data = request.get_json(force=True)
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                # Build dynamic SET clause only for provided fields
                allowed = ["customer_name", "env_name", "env_type", "db_host",
                           "db_port", "service_name", "pdb_name", "db_username",
                           "db_password", "description", "tags", "is_active"]
                sets, vals = [], []
                for field in allowed:
                    if field in data:
                        sets.append(f"{field} = :{len(vals)+1}")
                        vals.append(data[field])
                if not sets:
                    return jsonify({"error": "No fields to update"}), 400
                sets.append(f"updated_at = SYSTIMESTAMP")
                vals.append(env_id)
                cur.execute(
                    f"UPDATE environments SET {', '.join(sets)} WHERE env_id = :{len(vals)}",
                    vals,
                )
                conn.commit()
        return jsonify({"ok": True})
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/api/environments/<int:env_id>", methods=["DELETE"])
def delete_environment(env_id):
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM environments WHERE env_id = :1", [env_id])
                conn.commit()
        return jsonify({"ok": True})
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


# ─────────────────────────────────────────────────────────────
# Routes – Database Servers (reusable templates)
# ─────────────────────────────────────────────────────────────

@app.route("/api/database-servers", methods=["GET"])
def list_database_servers():
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT db_server_id, server_name, description,
                           db_host, db_port, service_name, pdb_name, tags,
                           is_active,
                           TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS created_at,
                           TO_CHAR(updated_at, 'YYYY-MM-DD HH24:MI') AS updated_at
                      FROM database_servers
                     WHERE is_active = 1
                     ORDER BY server_name
                    """
                )
                servers = rows_to_list(cur)
        return jsonify(servers)
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/api/database-servers", methods=["POST"])
def create_database_server():
    data = request.get_json(force=True)
    required = ["server_name", "db_host", "db_port", "service_name"]
    missing = [f for f in required if not data.get(f)]
    if missing:
        return jsonify({"error": f"Missing fields: {', '.join(missing)}"}), 400

    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                var = cur.var(oracledb.NUMBER)
                cur.execute(
                    """
                    INSERT INTO database_servers
                        (server_name, description, db_host, db_port,
                         service_name, pdb_name, tags, is_active)
                    VALUES (:1,:2,:3,:4,:5,:6,:7,:8)
                    RETURNING db_server_id INTO :9
                    """,
                    [
                        data["server_name"], data.get("description"),
                        data["db_host"], int(data["db_port"]),
                        data["service_name"], data.get("pdb_name"),
                        data.get("tags"), 1, var,
                    ],
                )
                conn.commit()
                new_id = var.getvalue()[0]
        return jsonify({"db_server_id": int(new_id)}), 201
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/api/database-servers/<int:server_id>", methods=["PUT"])
def update_database_server(server_id):
    data = request.get_json(force=True)
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                allowed = ["server_name", "description", "db_host", "db_port",
                          "service_name", "pdb_name", "tags", "is_active"]
                sets, vals = [], []
                for field in allowed:
                    if field in data:
                        sets.append(f"{field} = :{len(vals)+1}")
                        vals.append(data[field])
                if not sets:
                    return jsonify({"error": "No fields to update"}), 400
                sets.append("updated_at = SYSTIMESTAMP")
                vals.append(server_id)
                cur.execute(
                    f"UPDATE database_servers SET {', '.join(sets)} WHERE db_server_id = :{len(vals)}",
                    vals,
                )
                conn.commit()
        return jsonify({"ok": True})
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/api/database-servers/<int:server_id>", methods=["DELETE"])
def delete_database_server(server_id):
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM database_servers WHERE db_server_id = :1", [server_id])
                conn.commit()
        return jsonify({"ok": True})
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


# ─────────────────────────────────────────────────────────────
# Routes – Commands catalogue
# ─────────────────────────────────────────────────────────────

@app.route("/api/commands", methods=["GET"])
def list_commands():
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT cmd_id, cmd_name, cmd_type, cmd_action,
                           cmd_sql, description, icon, btn_style, sort_order
                      FROM commands
                     WHERE is_active = 1
                     ORDER BY sort_order, cmd_name
                    """
                )
                cmds = rows_to_list(cur)
        return jsonify(cmds)
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


# ─────────────────────────────────────────────────────────────
# Routes – Run a command against an environment
# ─────────────────────────────────────────────────────────────

@app.route("/api/environments/<int:env_id>/run", methods=["POST"])
def run_command(env_id):
    """
    Body (JSON):
      { "cmd_id": 3 }                          → run a predefined command
      { "sql": "SELECT * FROM dual" }          → run ad-hoc SQL
    """
    env = get_env_by_id(env_id)
    if env is None:
        abort(404)

    data = request.get_json(force=True)
    cmd_id: int | None = data.get("cmd_id")
    ad_hoc_sql: str | None = (data.get("sql") or "").strip() or None

    result: dict = {}
    status = "error"
    duration_ms = 0

    try:
        if cmd_id:
            # Fetch command definition from registry
            with registry_conn() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT cmd_type, cmd_action, cmd_sql FROM commands WHERE cmd_id = :1",
                        [cmd_id],
                    )
                    row = cur.fetchone()
            if row is None:
                return jsonify({"error": "Command not found"}), 404

            cmd_type, cmd_action, cmd_sql = row
            if cmd_type == "lifecycle":
                result = run_lifecycle(env, cmd_action)
            else:  # sql / info
                result = run_sql_on_customer(env, cmd_sql)

        elif ad_hoc_sql:
            result = run_sql_on_customer(env, ad_hoc_sql)
        else:
            return jsonify({"error": "Provide cmd_id or sql"}), 400

        status = "error" if "error" in result else "success"
        duration_ms = result.get("duration_ms", 0)

    except Exception as exc:
        result = {"error": str(exc)}
        status = "error"

    write_log(
        env_id=env_id,
        cmd_id=cmd_id,
        ad_hoc_sql=ad_hoc_sql,
        status=status,
        output=json.dumps(result) if status == "success" else None,
        error=result.get("error"),
        duration_ms=duration_ms,
    )

    return jsonify(result)


# ─────────────────────────────────────────────────────────────
# Routes – Command log
# ─────────────────────────────────────────────────────────────

@app.route("/api/command-log", methods=["GET"])
def command_log():
    env_id = request.args.get("env_id", type=int)
    limit  = request.args.get("limit", 50, type=int)
    try:
        with registry_conn() as conn:
            with conn.cursor() as cur:
                where = "WHERE cl.env_id = :1" if env_id else ""
                params = [env_id, limit] if env_id else [limit]
                cur.execute(
                    f"""
                    SELECT cl.log_id,
                           e.customer_name, e.env_name,
                           c.cmd_name,
                           cl.ad_hoc_sql,
                           TO_CHAR(cl.run_at, 'YYYY-MM-DD HH24:MI:SS') AS run_at,
                           cl.run_by, cl.status, cl.duration_ms,
                           cl.error_detail
                      FROM command_log cl
                      JOIN environments e ON e.env_id = cl.env_id
                      LEFT JOIN commands c ON c.cmd_id = cl.cmd_id
                     {where}
                     ORDER BY cl.run_at DESC
                     FETCH FIRST :{len(params)} ROWS ONLY
                    """,
                    params,
                )
                logs = rows_to_list(cur)
        return jsonify(logs)
    except oracledb.DatabaseError as exc:
        return jsonify({"error": str(exc)}), 500


# ─────────────────────────────────────────────────────────────
# Routes – Quick connectivity test
# ─────────────────────────────────────────────────────────────

@app.route("/api/environments/<int:env_id>/ping", methods=["POST"])
def ping_environment(env_id):
    env = get_env_by_id(env_id)
    if env is None:
        abort(404)
    start = time.time()
    try:
        with customer_conn(env) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 FROM dual")
        elapsed = int((time.time() - start) * 1000)
        return jsonify({"status": "online", "duration_ms": elapsed})
    except oracledb.DatabaseError as exc:
        elapsed = int((time.time() - start) * 1000)
        return jsonify({"status": "offline", "error": str(exc), "duration_ms": elapsed})


if __name__ == "__main__":
    app.run(debug=os.getenv("FLASK_DEBUG", "true").lower() == "true", port=5000)
