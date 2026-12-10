-- Run 19C (owner instruction, 10 December 2026): the Oakland 5 seater corner is a
-- scattered back sofa. Its SKU (OKSB5C-T: Oakland Scattered Back 5 Corner), web address,
-- photo, range and product descriptions, and every past order line ("Oakland 5 Seater
-- Corner Scattered Back", 7 orders 7 Nov - 7 Dec) say so; only the title and the back
-- attribute had become "High Back". Corrects those two fields only. Product ID, variant
-- ID, SKU, slug, price (base £649; the seasonal £50 is applied by the offer, not here),
-- orders and tracking are unchanged. The Oakland high back 2, 3 and 3+2 are untouched.
update public.products
set title = 'Oakland 5 Seater Corner Scattered Back',
    axis2_value = 'Scattered Back'
where id = '478ed560-b01a-4def-94a5-2db96433e715'
  and slug = 'oakland-scattered-back-5-seater-corner'
  and base_price = 649;
