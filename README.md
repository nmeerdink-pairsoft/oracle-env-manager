# Oracle Environment Manager

A local web dashboard for managing and operating multiple customer Oracle PDB environments from a single interface.

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│  Browser  →  Flask (app.py)  →  Registry PDB  (your schema) │
│                     │                                        │
│                     └→  Customer PDB A  (Acme Prod)         │
│                     └→  Customer PDB B  (Globex Prod)        │
│                     └→  Customer PDB C  (Initech Prod)       │
└──────────────────────────────────────────────────────────────┘
```

The **Registry PDB** is your own Oracle PDB that stores:
- Connection info for every customer environment
- A catalogue of runnable commands/queries
- An audit log of every action taken from the dashboard
- (Future) User accounts for role-based access

---

## Quick Start

### 1. Prerequisites

- Python 3.11+
- Oracle Instant Client (required by `python-oracledb` in thick mode, or skip for thin mode)
- Access to an Oracle CDB/PDB to use as the registry

### 2. Install dependencies

```bash
cd oracle-env-manager
python -m venv .venv
.venv\Scripts\activate          # Windows
pip install -r requirements.txt
```

### 3. Set up the Registry PDB

Connect to your registry PDB as a DBA and create a dedicated schema user:

```sql
-- Run as SYSDBA on the registry CDB / PDB
CREATE USER envmgr IDENTIFIED BY "your_password"
  DEFAULT TABLESPACE users
  QUOTA UNLIMITED ON users;
GRANT CREATE SESSION, CREATE TABLE, CREATE SEQUENCE TO envmgr;
```

Then run the setup script as the `envmgr` user:

```sql
@sql/setup_registry.sql
```

Optionally seed example environments:

```sql
@sql/seed_example.sql
```

### 4. Configure connection

```bash
copy .env.example .env
```

Edit `.env` with your registry PDB details:

```
REGISTRY_HOST=localhost
REGISTRY_PORT=1521
REGISTRY_SERVICE=ENVMGR
REGISTRY_USER=envmgr
REGISTRY_PASSWORD=your_password
```

### 5. Run the app

```bash
python app.py
```

Open **http://localhost:5000** in your browser.

---

## Features

| Feature | Description |
|---|---|
| **Environment overview** | All customer PDBs grouped by customer, filterable by type |
| **Connectivity ping** | Test reachability of any environment in one click |
| **Predefined commands** | Buttons for common operations (open/close PDB, sessions, tablespace, etc.) |
| **Ad-hoc SQL** | Run any SELECT query against a customer PDB directly from the browser |
| **Activity log** | Full audit trail of every command run from the dashboard |
| **CRUD environments** | Add, edit, delete environments via the UI |

---

## PDB Lifecycle Commands

These commands require that the DB user configured for the environment has `ALTER PLUGGABLE DATABASE` privilege (i.e. a DBA or CDB-level user). If you use a PDB-local user for most queries, configure a separate privileged user for lifecycle operations, or grant the required privilege.

```sql
-- Grant on CDB root as SYSDBA
GRANT ALTER PLUGGABLE DATABASE TO c##envmgr_dba;
```

---

## Adding Custom Commands

Insert into the `COMMANDS` table in your registry PDB:

```sql
INSERT INTO commands (cmd_name, cmd_type, cmd_sql, description, icon, btn_style, sort_order)
VALUES (
  'Long-Running Queries',
  'sql',
  'SELECT sql_id, elapsed_time/1e6 elapsed_sec, sql_text
     FROM v$sql
    WHERE elapsed_time > 10000000
    ORDER BY elapsed_time DESC
    FETCH FIRST 20 ROWS ONLY',
  'Show queries running longer than 10 seconds',
  'clock',
  'warning',
  80
);
COMMIT;
```

Refresh the browser and the new button will appear automatically in the command modal.

---

## Roadmap

- [ ] Password encryption (AES via `cryptography` package)
- [ ] User login using `app_users` table (bcrypt, Flask-Login)
- [ ] Role-based access (viewers can't run lifecycle commands)
- [ ] Per-environment connection test on page load
- [ ] Dark/light theme toggle
- [ ] Export query results as CSV

---

## Project Structure

```
oracle-env-manager/
├── app.py                   Flask application & API routes
├── config.py                (optional) shared config helpers
├── requirements.txt
├── .env.example             Copy to .env and fill in values
├── sql/
│   ├── setup_registry.sql   Registry PDB schema + default commands
│   └── seed_example.sql     Example environment data
├── templates/
│   └── index.html           Single-page dashboard template
└── static/
    ├── css/style.css
    └── js/app.js
```
