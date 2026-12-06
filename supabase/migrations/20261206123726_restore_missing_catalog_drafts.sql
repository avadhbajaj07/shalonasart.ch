-- Restore legacy catalog entries to the studio without publishing their archived images.
with archived (position, slug, title, description, philosophy, year, medium, dimensions,
               status, category, image_url, thumbnail_url, accession, width, height, aspect_ratio) as (
  values
  (1, 'explosive-breakthrough', 'Explosive breakthrough', 'an explosive, joyful and energetic play of blues, expressing the power of the feminine.  This one done mostly in oil for realistic skin tones', 'an explosive, joyful and energetic play of blues, expressing the power of the feminine.  This one done mostly in oil for realistic skin tones', '2026', 'Oil Piant and Canvas', '80 x 100cm', 'in_progress', 'Unfinished Works', '/wp-content/uploads/2026/02/img_0837.jpg', '/wp-content/uploads/2026/02/img_0837.jpg', 'SHA-2026-17', 2000, 1408, 1.42),
  (2, 'soul-presentation', 'Soul Presentation', 'Exposing your emotion through art and music is never easy...but you will reach someone who needs it', 'Exposing your emotion through art and music is never easy...but you will reach someone who needs it', '2023', 'Acrylic on Canvas', '50 x 70cm', 'available', 'Figurative Abstracts', '/wp-content/uploads/2026/02/img_0837.jpg', '/wp-content/uploads/2026/02/img_0837.jpg', 'SHA-2026-24', 2000, 1408, 1.42),
  (3, 'waterfall-and-tree-small-version', 'Waterfall and Tree small version', 'A quiet blend of emotion and color, this piece captures a fleeting moment between chaos and calm. Soft textures and bold strokes come together to express inner movement and silent strength. Inspired by nature and human connection, this artwork reflects harmony in contrast.  Here we see small version of original', 'A quiet blend of emotion and color, this piece captures a fleeting moment between chaos and calm. Soft textures and bold strokes come together to express inner movement and silent strength. Inspired by nature and human connection, this artwork reflects harmony in contrast.  Here we see small version of original', '2025', 'Mixed Media', '60 x 60cm', 'not_for_sale', 'Abstract', '/wp-content/uploads/2026/02/img_0837.jpg', '/wp-content/uploads/2026/02/img_0837.jpg', 'SHA-2026-28', 2000, 1408, 1.42),
  (4, 'many-worlds', 'Many worlds', 'Bright, happy fluorescent colours suggesting many possibilities', 'Bright, happy fluorescent colours suggesting many possibilities', '2026', 'Acrylic on Canvas', '80 x 80cm', 'available', 'Abstract', '/wp-content/uploads/2026/02/img_0837.jpg', '/wp-content/uploads/2026/02/img_0837.jpg', 'SHA-2026-32', 2000, 1408, 1.42)
)
insert into public.artworks (
  slug, title, description, philosophy, year, medium, dimensions, status, category,
  image_url, thumbnail_url, accession, width, height, aspect_ratio, is_published, sort_order
)
select slug, title, description, philosophy, year, medium, dimensions, status, category,
       image_url, thumbnail_url, accession, width, height, aspect_ratio, false,
       (select coalesce(max(sort_order), 0) from public.artworks) + position
from archived
on conflict (slug) do nothing;
