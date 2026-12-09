-- Run as superuser (postgres). Creates the LostLink database.
SELECT 'CREATE DATABASE lostlink_db'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'lostlink_db')\gexec
