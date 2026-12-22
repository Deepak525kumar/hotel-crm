-- Reverses 20261223120000_account_deletion_request. Lost: the record of who
-- asked to delete their account and who completed it. The accounts
-- themselves are untouched (a completed request already soft-deleted its
-- user through users.deleteUser; a pending one left the user deactivated --
-- reactivate those by hand first if the feature is being withdrawn).
-- After running: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261223120000_account_deletion_request';
DROP TABLE IF EXISTS "AccountDeletionRequest";
DROP TYPE IF EXISTS "AccountDeletionStatus";
