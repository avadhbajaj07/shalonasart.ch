import { z } from 'zod';
import { supabase } from '../lib/supabase';
import { artworks as initialArtworks } from '../data/artworks';
import { journals as initialJournals } from '../data/journals';

const MASTER_ARTWORKS_KEY = 'shalona_master_artworks';
const MASTER_JOURNALS_KEY = 'shalona_master_journals';
const CATEGORIES_STORAGE_KEY = 'shalona_custom_categories';
const JOURNAL_CATEGORIES_STORAGE_KEY = 'shalona_custom_journal_categories';

export const DEFAULT_CATEGORIES = [
  'Abstract',
  'Figurative Abstracts',
  'Expressions',
  'Unfinished Works'
];

export const DEFAULT_JOURNAL_CATEGORIES = [
  'Studio Reflections',
  'Philosophy of Stillness',
  'Technique & Pigments',
  'Atelier Notes'
];

/**
 * Zod validation schema for artwork creation and updates
 */
export const ArtworkInputSchema = z.object({
  title: z.string().min(1, 'Artwork title is required'),
  category: z.string().min(1, 'Category is required'),
  dimensions: z.string().optional().default('100 × 80 cm'),
  medium: z.string().optional().default('Mixed media on linen'),
  year: z.string().optional().default(new Date().getFullYear().toString()),
  philosophy: z.string().optional().default(''),
  status: z.string().optional().default('Available'),
  image: z.string().min(1, 'Artwork image is required'),
  featured: z.boolean().optional().default(false),
  isPublished: z.boolean().optional().default(true),
});

/**
 * Maps Supabase DB row to the frontend artwork model
 */
export function mapSupabaseToArtwork(row) {
  const normStatus = (row.status || 'available').toLowerCase();
  let uiStatus = 'Available';
  if (normStatus.includes('sold') || normStatus.includes('not') || normStatus.includes('private')) {
    uiStatus = 'Sold';
  } else if (normStatus.includes('progress') || normStatus.includes('unfinish')) {
    uiStatus = 'In Progress';
  }

  const rawCat = row.category || 'Abstract';
  const catArray = rawCat.split(',').map(s => s.trim()).filter(Boolean);

  return {
    id: row.id,
    accession: row.accession || `SHA-${row.year || '2026'}-${String(row.sort_order || 1).padStart(2, '0')}`,
    title: row.title,
    slug: row.slug,
    category: rawCat,
    categories: catArray.length > 0 ? catArray : ['Abstract'],
    primaryCategory: catArray[0] || 'Abstract',
    secondaryCategory: catArray[1] || '',
    image: row.image_url || '/wp-content/uploads/2026/11/IMG_1085-scaled.jpg',
    thumbnail: row.thumbnail_url || row.image_url || '/wp-content/uploads/2026/11/IMG_1085-654x1024.jpg',
    localImage: row.image_url,
    year: String(row.year || '2026'),
    medium: row.medium || 'Mixed media, acrylic emulsions & earth pigments on linen',
    dimensions: row.dimensions || '100 × 80 cm',
    caption: row.description || row.philosophy || 'Original artwork by Shalona, Richterswil, Switzerland.',
    philosophy: row.philosophy || row.description || '',
    status: uiStatus,
    isSold: uiStatus === 'Sold',
    featured: Boolean(row.featured),
    width: row.width || 1800,
    height: row.height || 2400,
    aspectRatio: Number(row.aspect_ratio || 0.75),
    artist: 'Shalona',
    purchaseStatus: uiStatus,
    sortOrder: row.sort_order || 0,
    isPublished: row.is_published ?? true,
    imagePath: row.image_path || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function publishArtworkCache(artworks) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(MASTER_ARTWORKS_KEY, JSON.stringify(artworks));
  } catch (error) {
    console.warn('Could not cache artworks:', error);
  }
  window.dispatchEvent(new CustomEvent('shalona_artworks_updated', { detail: artworks }));
}

async function requestArtworkAdmin(action, payload = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in to manage artworks.');

  const response = await fetch('/api/admin-artwork', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error || 'The artwork request could not be completed. Please try again.');
  }
  return result;
}

export async function loadAdminArtworks() {
  const { data } = await requestArtworkAdmin('list');
  if (!Array.isArray(data)) throw new Error('The inventory could not be loaded.');
  return data.map(mapSupabaseToArtwork);
}

/** Refresh the public catalog without putting drafts in the public cache. */
export async function loadArtworksFromSupabase() {
  try {
    const { data, error } = await supabase.from('artworks').select('*')
      .eq('is_published', true).order('sort_order');
    if (error) throw error;
    const artworks = data.map(mapSupabaseToArtwork);
    publishArtworkCache(artworks);
    return artworks;
  } catch (error) {
    console.warn('Could not refresh the public catalog:', error);
    return getLiveArtworks();
  }
}

/**
 * Get all available categories (base + user created)
 */
export function getCategories() {
  try {
    const saved = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return Array.from(new Set([...DEFAULT_CATEGORIES, ...parsed]));
    }
  } catch (e) {
    console.warn('Error reading categories from localStorage:', e);
  }
  return DEFAULT_CATEGORIES;
}

/**
 * Add a new custom category
 */
export function addCategory(categoryName) {
  const trimmed = categoryName?.trim();
  if (!trimmed) return getCategories();
  
  const current = getCategories();
  if (!current.includes(trimmed)) {
    const updated = [...current, trimmed];
    try {
      localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('shalona_categories_updated', { detail: updated }));
    } catch (e) {
      console.error('Failed to save category:', e);
    }
    return updated;
  }
  return current;
}

/**
 * Remove a custom category (cannot remove DEFAULT_CATEGORIES)
 */
export function removeCategory(categoryName) {
  if (DEFAULT_CATEGORIES.includes(categoryName)) {
    return getCategories();
  }
  const current = getCategories();
  const updated = current.filter(c => c !== categoryName);
  try {
    const customOnly = updated.filter(c => !DEFAULT_CATEGORIES.includes(c));
    localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(customOnly));
    window.dispatchEvent(new CustomEvent('shalona_categories_updated', { detail: updated }));
  } catch (e) {
    console.error('Failed to remove category:', e);
  }
  return updated;
}

/**
 * Get all available journal categories
 */
export function getJournalCategories() {
  try {
    const saved = localStorage.getItem(JOURNAL_CATEGORIES_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return Array.from(new Set([...DEFAULT_JOURNAL_CATEGORIES, ...parsed]));
    }
  } catch (e) {
    console.warn('Error reading journal categories from localStorage:', e);
  }
  return DEFAULT_JOURNAL_CATEGORIES;
}

/**
 * Add a new custom journal category
 */
export function addJournalCategory(categoryName) {
  const trimmed = categoryName?.trim();
  if (!trimmed) return getJournalCategories();
  
  const current = getJournalCategories();
  if (!current.includes(trimmed)) {
    const updated = [...current, trimmed];
    try {
      localStorage.setItem(JOURNAL_CATEGORIES_STORAGE_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('shalona_journal_categories_updated', { detail: updated }));
    } catch (e) {
      console.error('Failed to save journal category:', e);
    }
    return updated;
  }
  return current;
}

/**
 * Generate URL safe slug from text
 */
export function generateSlug(text) {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/--+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
}

/**
 * Get all live artworks (Master collection including original + custom additions + edits)
 */
export function getLiveArtworks() {
  try {
    const saved = typeof window !== 'undefined' ? localStorage.getItem(MASTER_ARTWORKS_KEY) : null;
    if (saved) {
      let parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.filter(art => art.isPublished !== false);
      }
    }
    return initialArtworks.filter(art => art.isPublished !== false);
  } catch (e) {
    console.warn('Error loading master artworks:', e);
    return initialArtworks.filter(art => art.isPublished !== false);
  }
}

/**
 * Upload an artwork image directly to Supabase Storage bucket 'artworks'
 * Supports File, Blob, or { blob, dataUrl } meta objects.
 * Uses direct storage upload with fallback to serverless Service Role upload.
 */
export async function uploadArtworkImageToSupabase(fileOrMeta, slug) {
  try {
    const isMeta = fileOrMeta && typeof fileOrMeta === 'object' && fileOrMeta.blob;
    const blob = isMeta ? fileOrMeta.blob : fileOrMeta;
    const dataUrl = isMeta ? fileOrMeta.dataUrl : null;
    const filename = fileOrMeta?.name || `${slug || 'artwork'}.jpg`;
    const ext = filename.includes('.') ? filename.split('.').pop().toLowerCase() : 'jpg';
    const cleanSlug = generateSlug(slug || 'artwork');
    const storagePath = `images/${cleanSlug}-${Date.now()}.${ext}`;

    // 1. Direct Supabase Storage client upload
    if (blob) {
      try {
        const { data, error } = await supabase.storage
          .from('artworks')
          .upload(storagePath, blob, {
            contentType: blob.type || 'image/jpeg',
            upsert: true,
          });

        if (!error && data) {
          const { data: publicData } = supabase.storage
            .from('artworks')
            .getPublicUrl(storagePath);

          return {
            path: storagePath,
            url: publicData.publicUrl,
          };
        }
      } catch (clientErr) {
        console.warn('Direct client storage upload attempt failed:', clientErr.message);
      }
    }

    // 2. Serverless fallback backed by Service Role Key
    let base64String = dataUrl;
    if (!base64String && blob) {
      base64String = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }

    if (base64String) {
      const { path, url } = await requestArtworkAdmin('upload', {
        fileBase64: base64String,
        filename,
        slug: cleanSlug,
        contentType: blob ? blob.type : 'image/jpeg',
      });
      if (url) return { path, url };
    }

    throw new Error('Could not upload image to storage via client or serverless API.');
  } catch (err) {
    console.error('Failed to upload image to Supabase Storage:', err);
    throw err;
  }
}

/**
 * Add a new artwork (Saves directly to Supabase and updates local store)
 */
export async function saveArtwork(artworkData, inventory) {
  // Validate input
  ArtworkInputSchema.parse(artworkData);

  const slug = generateSlug(artworkData.title || `artwork-${Date.now()}`);
  const sortOrder = Math.max(0, ...inventory.map(art => art.sortOrder)) + 1;

  const dbStatus = (artworkData.status || 'Available').toLowerCase().includes('sold')
    ? 'sold'
    : (artworkData.status || '').toLowerCase().includes('not')
    ? 'not_for_sale'
    : (artworkData.category === 'Unfinished Works')
    ? 'in_progress'
    : 'available';

  const row = {
    title: artworkData.title.trim(),
    slug,
    description: artworkData.caption || artworkData.philosophy || null,
    philosophy: artworkData.philosophy || artworkData.caption || null,
    year: String(artworkData.year || new Date().getFullYear()),
    medium: artworkData.medium || 'Mixed media, acrylic emulsions & earth pigments on linen',
    dimensions: artworkData.dimensions || '100 × 80 cm',
    price: artworkData.price ? Number(artworkData.price) : null,
    currency: 'CHF',
    status: dbStatus,
    category: artworkData.category || 'Abstract',
    image_path: artworkData.imagePath || null,
    image_url: artworkData.image,
    thumbnail_url: artworkData.thumbnail || artworkData.image,
    sort_order: sortOrder,
    is_published: artworkData.isPublished !== false,
    featured: Boolean(artworkData.featured),
    accession: `SHA-${artworkData.year || new Date().getFullYear()}-${String(sortOrder).padStart(2, '0')}`,
    verification_status: 'verified',
    is_locked: false,
  };

  const { data } = await requestArtworkAdmin('save', { artworkData: row });
  if (!data) throw new Error('The database did not confirm the new artwork.');
  await loadArtworksFromSupabase();
  return mapSupabaseToArtwork(data);
}

/** Save only changed fields against the artwork’s permanent database ID. */
export async function updateArtwork(artwork, fields) {
  const updates = {};
  const columnNames = {
    title: 'title',
    category: 'category',
    dimensions: 'dimensions',
    medium: 'medium',
    year: 'year',
    philosophy: 'philosophy',
    caption: 'description',
    image: 'image_url',
    thumbnail: 'thumbnail_url',
    imagePath: 'image_path',
    isPublished: 'is_published',
    featured: 'featured',
  };

  for (const [field, column] of Object.entries(columnNames)) {
    if (Object.hasOwn(fields, field)) updates[column] = fields[field];
  }
  if (Object.hasOwn(fields, 'status')) {
    updates.status = { Sold: 'sold', 'In Progress': 'in_progress' }[fields.status] || 'available';
  }
  if (!Object.keys(updates).length) return artwork;

  const { data } = await requestArtworkAdmin('update', { id: artwork.id, updates });
  if (!data) throw new Error('The database did not confirm the artwork changes.');
  await loadArtworksFromSupabase();
  return mapSupabaseToArtwork(data);
}

export async function deleteArtwork(artwork) {
  const { deletedCount } = await requestArtworkAdmin('delete', {
    id: artwork.id,
    imagePath: artwork.imagePath,
  });
  if (!deletedCount) throw new Error('The artwork could not be deleted. Refresh the inventory.');
  await loadArtworksFromSupabase();
}

export async function reorderArtworks(orderedArtworks) {
  await requestArtworkAdmin('reorder', {
    items: orderedArtworks.map((art, index) => ({
      id: art.id,
      sort_order: index + 1,
    })),
  });
  await loadArtworksFromSupabase();
}

/**
 * Get all live journals
 */
export function getLiveJournals() {
  try {
    const saved = typeof window !== 'undefined' ? localStorage.getItem(MASTER_JOURNALS_KEY) : null;
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
    const oldCustom = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem('shalona_custom_journals') || '[]') : [];
    const initial = [...oldCustom, ...initialJournals];
    if (typeof window !== 'undefined') {
      localStorage.setItem(MASTER_JOURNALS_KEY, JSON.stringify(initial));
    }
    return initial;
  } catch (e) {
    console.warn('Error loading master journals:', e);
    return initialJournals;
  }
}

/**
 * Add a new journal reflection
 */
export function saveJournal(journalData) {
  try {
    const list = getLiveJournals();
    const id = Date.now();
    const slug = generateSlug(journalData.title || `journal-${id}`);
    
    const newJournal = {
      id,
      title: journalData.title || 'Untitled Meditation',
      slug,
      date: journalData.date || new Date().toISOString().split('T')[0],
      readTime: journalData.readTime || '3 min read',
      category: journalData.category || 'Studio Reflections',
      excerpt: journalData.excerpt || '',
      content: journalData.content || '',
      image: journalData.image || null,
      artworkSlug: journalData.artworkSlug || null,
      tags: journalData.tags || ['Richterswil', 'Stillness'],
      featured: Boolean(journalData.featured),
      author: 'Shalona',
      createdAt: new Date().toISOString()
    };

    const updated = [newJournal, ...list];
    if (typeof window !== 'undefined') {
      localStorage.setItem(MASTER_JOURNALS_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('shalona_journals_updated', { detail: updated }));
    }
    return newJournal;
  } catch (e) {
    console.error('Failed to save journal:', e);
    throw e;
  }
}

/**
 * Update an existing journal
 */
export function updateJournal(id, updatedFields) {
  try {
    const list = getLiveJournals();
    const index = list.findIndex(j => j.id === id || String(j.id) === String(id));
    if (index === -1) {
      throw new Error(`Journal with id ${id} not found`);
    }

    const current = list[index];
    const newTitle = updatedFields.title !== undefined ? updatedFields.title.trim() : current.title;
    const slug = updatedFields.slug || (newTitle !== current.title ? generateSlug(newTitle) : current.slug);

    const updated = {
      ...current,
      ...updatedFields,
      title: newTitle,
      slug,
      updatedAt: new Date().toISOString()
    };

    const nextList = [...list];
    nextList[index] = updated;
    if (typeof window !== 'undefined') {
      localStorage.setItem(MASTER_JOURNALS_KEY, JSON.stringify(nextList));
      window.dispatchEvent(new CustomEvent('shalona_journals_updated', { detail: nextList }));
    }
    return updated;
  } catch (e) {
    console.error('Failed to update journal:', e);
    throw e;
  }
}

/**
 * Delete a journal
 */
export function deleteJournal(id) {
  try {
    const list = getLiveJournals();
    const filtered = list.filter(j => j.id !== id && String(j.id) !== String(id));
    if (typeof window !== 'undefined') {
      localStorage.setItem(MASTER_JOURNALS_KEY, JSON.stringify(filtered));
      window.dispatchEvent(new CustomEvent('shalona_journals_updated', { detail: filtered }));
    }
    return true;
  } catch (e) {
    console.error('Failed to delete journal:', e);
    return false;
  }
}

/**
 * Reset journals to default
 */
export function resetToDefaultJournals() {
  if (typeof window !== 'undefined') {
    localStorage.setItem(MASTER_JOURNALS_KEY, JSON.stringify(initialJournals));
    window.dispatchEvent(new CustomEvent('shalona_journals_updated', { detail: initialJournals }));
  }
  return initialJournals;
}

/**
 * Client-side high-fidelity image compression before upload
 */
export function compressImageFile(file, maxWidth = 1600, maxHeight = 1600, quality = 0.85) {
  return new Promise((resolve, reject) => {
    if (!file.type.match(/image.*/)) {
      return reject(new Error('File is not an image'));
    }

    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      const image = new Image();
      image.onload = () => {
        let width = image.width;
        let height = image.height;

        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        
        // Also convert to Blob for direct Supabase Storage uploads
        canvas.toBlob((blob) => {
          resolve({
            dataUrl,
            blob,
            width,
            height,
            size: blob ? blob.size : 0
          });
        }, 'image/jpeg', quality);
      };
      image.onerror = (e) => reject(e);
      image.src = readerEvent.target.result;
    };
    reader.onerror = (e) => reject(e);
    reader.readAsDataURL(file);
  });
}

/**
 * Export full studio database archive as JSON backup
 */
export function exportStudioBackup(inventory = getLiveArtworks()) {
  const backup = {
    exportedAt: new Date().toISOString(),
    artist: "Shalona Fine Art Atelier, Richterswil",
    categories: getCategories(),
    artworks: inventory,
    journals: getLiveJournals()
  };

  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `shalona-atelier-backup-${new Date().toISOString().split('T')[0]}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
