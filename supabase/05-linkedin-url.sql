ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS linkedin_url text;

-- Member: update their own LinkedIn URL
CREATE OR REPLACE FUNCTION public.update_my_linkedin_url(p_linkedin_url text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  UPDATE public.profiles
  SET linkedin_url = NULLIF(TRIM(p_linkedin_url), '')
  WHERE id = auth.uid();
END;
$$;

-- Admin: update any member's LinkedIn URL
CREATE OR REPLACE FUNCTION public.admin_update_member_linkedin_url(
  p_user_id uuid,
  p_linkedin_url text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  UPDATE public.profiles
  SET linkedin_url = NULLIF(TRIM(p_linkedin_url), '')
  WHERE id = p_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_my_linkedin_url(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_member_linkedin_url(uuid, text) TO authenticated;
