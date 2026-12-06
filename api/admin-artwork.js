// Vercel Serverless Function: /api/admin-artwork
// Server-side privileged operations for Shalona's Art Atelier artworks management
// Uses SUPABASE_SERVICE_ROLE_KEY to guarantee persistent CRUD in Supabase database & storage

import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITABLE_FIELDS = [
  'title', 'category', 'status', 'dimensions', 'medium', 'year',
  'philosophy', 'description', 'image_url', 'thumbnail_url', 'image_path',
  'is_published', 'featured',
];

function getServiceKey() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
  try {
    const envPath = path.resolve(process.cwd(), '.env.local');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      const match = content.match(/SUPABASE_SERVICE_ROLE_KEY\s*=\s*([^\r\n]+)/);
      if (match && match[1]) {
        return match[1].trim().replace(/^['"]|['"]$/g, '');
      }
    }
  } catch {
    // Ignore fallback errors
  }
  return null;
}

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mhiyjqcwdbqpmplghewi.supabase.co';
  const serviceKey = getServiceKey();
  if (!serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured on the server.');
  }
  return createClient(url, serviceKey, { auth: { persistSession: false } });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type'
  );
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Only POST is accepted.' });
  }

  try {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) {
      return res.status(401).json({ error: 'Sign in to manage artworks.' });
    }
    const supabase = getSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return res.status(401).json({ error: 'Your session expired. Sign in again.' });
    }
    const adminEmail = (process.env.ADMIN_EMAIL || 'info@shalonasart.ch').trim().toLowerCase();
    if (!user.email_confirmed_at || user.email?.toLowerCase() !== adminEmail) {
      return res.status(403).json({ error: 'Only the studio administrator can manage artworks.' });
    }
    const { action, id, slug, title, imagePath, updates, artworkData, items } = req.body || {};

    if (action === 'list') {
      const artworks = [];
      const pageSize = 100;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase.from('artworks').select('*')
          .order('sort_order').order('id').range(offset, offset + pageSize - 1);
        if (error) throw error;
        artworks.push(...data);
        if (data.length < pageSize) break;
      }
      return res.status(200).json({ data: artworks });
    }

    // 1. DELETE ARTWORK
    if (action === 'delete') {
      let deletedRows = [];

      // Try deleting by UUID if valid UUID format
      if (id && UUID_REGEX.test(String(id))) {
        const { data, error } = await supabase
          .from('artworks')
          .delete()
          .eq('id', id)
          .select();
        if (!error && Array.isArray(data) && data.length > 0) {
          deletedRows = data;
        }
      }

      // If not deleted yet, try deleting by slug
      if (deletedRows.length === 0 && slug) {
        const { data, error } = await supabase
          .from('artworks')
          .delete()
          .eq('slug', slug)
          .select();
        if (!error && Array.isArray(data) && data.length > 0) {
          deletedRows = data;
        }
      }

      // If still not deleted, try deleting by exact title
      if (deletedRows.length === 0 && title) {
        const { data, error } = await supabase
          .from('artworks')
          .delete()
          .ilike('title', title.trim())
          .select();
        if (!error && Array.isArray(data) && data.length > 0) {
          deletedRows = data;
        }
      }

      // Clean up Supabase storage image file if present
      if (deletedRows.length && imagePath) {
        try {
          await supabase.storage.from('artworks').remove([imagePath]);
        } catch (storageErr) {
          console.warn('Storage cleanup non-critical error:', storageErr.message);
        }
      }

      return res.status(200).json({
        success: true,
        action: 'delete',
        deletedCount: deletedRows.length,
        deletedArtwork: deletedRows[0] || null,
      });
    }

    // 2. UPDATE ARTWORK
    if (action === 'update') {
      if (typeof id !== 'string' || !UUID_REGEX.test(id)) {
        return res.status(400).json({ error: 'A valid artwork ID is required.' });
      }
      if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
        return res.status(400).json({ error: 'Artwork changes are required.' });
      }
      const fields = Object.keys(updates);
      if (!fields.length || fields.some(field => !EDITABLE_FIELDS.includes(field))) {
        return res.status(400).json({ error: 'The update contains invalid artwork fields.' });
      }
      if (Object.hasOwn(updates, 'title')) {
        if (typeof updates.title !== 'string' || !updates.title.trim()) {
          return res.status(400).json({ error: 'Enter an artwork title.' });
        }
        updates.title = updates.title.trim();
      }

      const { data, error } = await supabase.from('artworks')
        .update(updates).eq('id', id).select().maybeSingle();
      if (error) throw error;
      if (!data) {
        return res.status(404).json({ error: 'This artwork no longer exists. Refresh the inventory.' });
      }
      return res.status(200).json({
        success: true,
        action: 'update',
        data,
      });
    }

    // 3. CREATE / SAVE ARTWORK
    if (action === 'save') {
      if (!artworkData || typeof artworkData !== 'object') {
        return res.status(400).json({ error: 'artworkData payload is required.' });
      }

      const { data, error } = await supabase
        .from('artworks')
        .insert(artworkData)
        .select()
        .single();

      if (error) {
        return res.status(500).json({ error: error.message });
      }

      return res.status(200).json({
        success: true,
        action: 'save',
        data,
      });
    }

    // 4. REORDER ARTWORKS
    if (action === 'reorder') {
      if (!Array.isArray(items)) {
        return res.status(400).json({ error: 'items array is required.' });
      }

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const newSort = item.sort_order || i + 1;
        if (item.id && UUID_REGEX.test(String(item.id))) {
          const { error } = await supabase.from('artworks').update({ sort_order: newSort }).eq('id', item.id);
          if (error) throw error;
        } else if (item.slug) {
          const { error } = await supabase.from('artworks').update({ sort_order: newSort }).eq('slug', item.slug);
          if (error) throw error;
        }
      }

      return res.status(200).json({
        success: true,
        action: 'reorder',
        count: items.length,
      });
    }

    // 5. UPLOAD ARTWORK IMAGE (Bypasses RLS via Service Role Key)
    if (action === 'upload') {
      const { fileBase64, filename, contentType } = req.body || {};
      if (!fileBase64) {
        return res.status(400).json({ error: 'fileBase64 is required.' });
      }

      const cleanSlug = (slug || title || filename || 'artwork')
        .toString()
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^\w-]+/g, '') || 'artwork';

      const ext = (filename && filename.includes('.')) ? filename.split('.').pop() : 'jpg';
      const storagePath = `images/${cleanSlug}-${Date.now()}.${ext}`;

      const base64Data = fileBase64.replace(/^data:image\/\w+;base64,/, '');
      const fileBuffer = Buffer.from(base64Data, 'base64');

      const { data: uploadData, error: uploadErr } = await supabase.storage
        .from('artworks')
        .upload(storagePath, fileBuffer, {
          contentType: contentType || 'image/jpeg',
          upsert: true,
        });

      if (uploadErr) {
        return res.status(500).json({ error: uploadErr.message });
      }

      const { data: publicUrlData } = supabase.storage
        .from('artworks')
        .getPublicUrl(storagePath);

      return res.status(200).json({
        success: true,
        action: 'upload',
        path: storagePath,
        url: publicUrlData.publicUrl,
      });
    }

    return res.status(400).json({ error: `Unknown action: "${action}"` });
  } catch (error) {
    console.error('Server error in /api/admin-artwork:', error);
    return res.status(500).json({
      error: error.message || 'An error occurred while managing artwork.',
    });
  }
}
