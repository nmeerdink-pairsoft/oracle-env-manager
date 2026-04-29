-- ============================================================
-- Example seed data – adjust to reflect real environments
-- ============================================================

INSERT INTO environments (customer_name, env_name, env_type, db_host, db_port, service_name, pdb_name, db_username, db_password, description, tags)
VALUES ('Acme Corp',    'Production',   'production',   'db-acme-prod.internal',    1521, 'ACMEPRD',   'ACMEPRD',   'acme_app',  'secret1',  'Main production environment', 'critical,prod');

INSERT INTO environments (customer_name, env_name, env_type, db_host, db_port, service_name, pdb_name, db_username, db_password, description, tags)
VALUES ('Acme Corp',    'Staging',      'staging',      'db-acme-stage.internal',   1521, 'ACMESTG',   'ACMESTG',   'acme_app',  'secret2',  'Pre-production staging',      'staging');

INSERT INTO environments (customer_name, env_name, env_type, db_host, db_port, service_name, pdb_name, db_username, db_password, description, tags)
VALUES ('Globex',       'Production',   'production',   'db-globex-01.internal',    1521, 'GLBXPRD',   'GLBXPRD',   'glbx_svc',  'secret3',  NULL,                          'critical,prod');

INSERT INTO environments (customer_name, env_name, env_type, db_host, db_port, service_name, pdb_name, db_username, db_password, description, tags)
VALUES ('Globex',       'Test',         'test',         'db-globex-01.internal',    1521, 'GLBXTST',   'GLBXTST',   'glbx_svc',  'secret4',  'QA test environment',         'test');

INSERT INTO environments (customer_name, env_name, env_type, db_host, db_port, service_name, pdb_name, db_username, db_password, description, tags)
VALUES ('Initech',      'Production',   'production',   'db-initech-prod.internal', 1521, 'INITPRD',   'INITPRD',   'init_app',  'secret5',  NULL,                          'critical,prod');

COMMIT;
