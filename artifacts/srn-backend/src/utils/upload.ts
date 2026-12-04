import multer from 'multer';
import { supabase } from '../lib/supabase';
import path from 'path';

// Use memory storage for Supabase uploads
const storage = multer.memoryStorage();

const fileFilter = (req: any, file: any, cb: any) => {
  if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type! Please upload only images or PDFs.'), false);
  }
};

export const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
});

export const uploadToSupabase = async (file: Express.Multer.File, bucket: string, folder: string = '') => {
  const fileExt = path.extname(file.originalname);
  const fileName = `${folder}/${Date.now()}-${Math.round(Math.random() * 1e9)}${fileExt}`;
  
  const { data, error } = await supabase.storage
    .from(bucket)
    .upload(fileName, file.buffer, {
      contentType: file.mimetype,
      upsert: false,
    });

  if (error) {
    throw new Error(`Supabase Upload Error: ${error.message}`);
  }

  const { data: publicUrlData } = supabase.storage
    .from(bucket)
    .getPublicUrl(fileName);

  return publicUrlData.publicUrl;
};

const DATA_URL_IMAGE = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;
export const MAX_DATA_URL_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Turns a profile photo sent in a JSON body into a stored image address.
 * - a base64 data URL (data:image/...;base64,...) is uploaded to Supabase Storage;
 * - an https:// address (already uploaded) is kept as it is;
 * - anything else, or an image larger than 5 MB, gives null.
 */
export const storeProfilePhoto = async (value: unknown, bucket = 'avatars', folder = 'members'): Promise<string | null> => {
  if (typeof value !== 'string' || !value) return null;
  if (/^https:\/\/\S+$/i.test(value)) return value.length <= 2000 ? value : null;
  const match = value.match(DATA_URL_IMAGE);
  if (!match) return null;
  const mimetype = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_DATA_URL_IMAGE_BYTES) return null;
  const ext = mimetype.split('/')[1] === 'jpeg' ? '.jpg' : `.${mimetype.split('/')[1]}`;
  return uploadToSupabase({ buffer, mimetype, originalname: `photo${ext}` } as Express.Multer.File, bucket, folder);
};
