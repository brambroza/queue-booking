-- Per-shop LIFF look: brand colour, font, logo in the header.
-- Shape: {"color":"#RRGGBB"|null,"font":"kanit"|...,"show_logo":bool,"logo_shape":"rounded"|"circle","header":"white"|"brand"}
-- null = system default (green + Kanit, initial-letter avatar). The app validates and
-- normalises every field on read and write (src/lib/liff-theme/liff-theme.ts).

alter table public.shops
  add column if not exists liff_theme jsonb;

comment on column public.shops.liff_theme is
  'Per-shop LIFF theme (color, font, show_logo, logo_shape, header). null = system default.';
