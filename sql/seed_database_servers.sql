-- ============================================================
-- Sample Database Servers - seed data
-- ============================================================

INSERT INTO database_servers (server_name, description, db_host, db_port, service_name, pdb_name, tags)
VALUES ('Production East', 'Production database cluster, US-East region', '10.20.1.110', 1521, 'PDB_APRO_HOSTINGAPP.private.aprocloudvcn.oraclevcn.com', 'PDB_APRO_HOSTINGAPP', 'production,east');

INSERT INTO database_servers (server_name, description, db_host, db_port, service_name, pdb_name, tags)
VALUES ('Staging', 'Staging/Pre-prod database', '10.20.1.120', 1521, 'PDB_STAGING.private.aprocloudvcn.oraclevcn.com', 'PDB_STAGING', 'staging');

INSERT INTO database_servers (server_name, description, db_host, db_port, service_name, pdb_name, tags)
VALUES ('Development', 'Development/Test environment', '10.20.1.130', 1521, 'PDB_DEV.private.aprocloudvcn.oraclevcn.com', 'PDB_DEV', 'development,test');

COMMIT;
