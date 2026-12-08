-- service_capacity_rules policies only matched users_profile.shop_id, so
-- PUT /api/services/[id]/capacity-rules failed with 42501 ("new row violates
-- row-level security policy") and the soft-delete before it touched 0 rows for:
--   * super_admin acting in a shop via the portal_admin_shop_id cookie
--     (users_profile.shop_id stays NULL for the global account)
--   * users whose shop comes from user_roles rather than users_profile
-- The API already scopes every statement to the caller's resolved shop_id and
-- checks the role; align the policies with the other shop tables by using
-- can_access_shop (super_admin, a user_roles grant for that shop, or the shop
-- creator). Same fix as 202610250001 for payment_slips.

drop policy if exists service_capacity_rules_shop_read on public.service_capacity_rules;
create policy service_capacity_rules_shop_read on public.service_capacity_rules
  for select to authenticated
  using (public.can_access_shop(shop_id));

drop policy if exists service_capacity_rules_shop_write on public.service_capacity_rules;
create policy service_capacity_rules_shop_write on public.service_capacity_rules
  for all to authenticated
  using (public.can_access_shop(shop_id))
  with check (public.can_access_shop(shop_id));
