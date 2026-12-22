-- Migration: 003_restrict_usage_function
-- Description: Only the API server may count usage. The function runs with its owner's rights, and Postgres lets every
-- role call a new function, so without this a signed-in user could use up someone else's quota.

ALTER FUNCTION public.increment_user_usage(uuid, bigint) SET search_path = '';

REVOKE EXECUTE ON FUNCTION public.increment_user_usage(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_user_usage(uuid, bigint) TO service_role;
