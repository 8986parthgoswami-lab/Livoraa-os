-- Executed once by the official postgres image when the data volume is first created.
-- Integration tests migrate up and down in this database; never point them at livoraa_os.
CREATE DATABASE livoraa_os_test;
