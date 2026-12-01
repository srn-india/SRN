import { prisma } from '../../lib/prisma';
import { supabase } from '../../lib/supabase';
import fs from 'fs';
import path from 'path';
import { createCanvas, loadImage, registerFont } from 'canvas';
import QRCode from 'qrcode';

// Ensure bundled TrueType font is registered so canvas never renders tofu/square boxes
let fontRegistered = false;
function ensureFontRegistered() {
  if (fontRegistered) return;
  const possiblePaths = [
    path.join(process.cwd(), 'src', 'assets', 'fonts', 'Arial-Bold.ttf'),
    path.join(process.cwd(), 'dist', 'assets', 'fonts', 'Arial-Bold.ttf'),
    path.join(__dirname, '..', '..', 'assets', 'fonts', 'Arial-Bold.ttf'),
    path.join(__dirname, '..', '..', '..', 'src', 'assets', 'fonts', 'Arial-Bold.ttf'),
    '/usr/share/fonts/ttf-dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'
  ];

  for (const fp of possiblePaths) {
    if (fs.existsSync(fp)) {
      try {
        registerFont(fp, { family: 'SRN-Bold', weight: 'bold' });
        fontRegistered = true;
        break;
      } catch (err) {
        console.warn('Could not register font at:', fp, err);
      }
    }
  }
}

// The card is overwritten at a stable path (QR codes and old links keep working); a version
// parameter makes each fresh read bypass any copy cached before the card was regenerated.
export const withCacheBuster = (url: string) => `${url}${url.includes('?') ? '&' : '?'}v=${Date.now()}`;

export const generateAndUploadIdCard = async (membershipId: string, txClient?: any) => {
  try {
    ensureFontRegistered();

    const client = txClient || prisma;
    const membership = await client.membership.findUnique({
      where: { id: membershipId },
      include: { user: true }
    });

    if (!membership || membership.status !== 'ACTIVE') {
      console.error(`Cannot generate ID card for membership ${membershipId}: Not active or not found.`);
      return null;
    }

    // Fetch template from raw GitHub URL or local asset
    let image = null;
    const localTemplate = path.join(process.cwd(), 'src', 'assets', 'id-card.jpeg');
    if (fs.existsSync(localTemplate)) {
      try {
        image = await loadImage(localTemplate);
      } catch (e) {
        // Fallback to URL
      }
    }
    if (!image) {
      const templateUrl = 'https://raw.githubusercontent.com/srn-india/SRN/main/artifacts/srn-backend/src/assets/id-card.jpeg';
      image = await loadImage(templateUrl);
    }

    const canvas = createCanvas(image.width, image.height);
    const ctx = canvas.getContext('2d');

    ctx.drawImage(image, 0, 0, image.width, image.height);

    ctx.fillStyle = '#000000';
    ctx.font = 'bold 38px "SRN-Bold", "DejaVu Sans", Arial, sans-serif';

    const valueX = image.width * 0.35;
    const nameY = image.height * 0.565;
    const phoneY = image.height * 0.68;
    const idX = image.width * 0.38;
    const idY = image.height * 0.79;

    const avatarRadius = image.width * 0.138;
    const avatarX = image.width * 0.84;
    const avatarY = image.height * 0.43;

    const fullName = [membership.user.firstName, membership.user.lastName].filter(Boolean).join(' ').trim() || 'Member';
    const nameMaxWidth = avatarX - avatarRadius - valueX - 20;
    const nameFontSize = Math.min(38, 38 * nameMaxWidth / ctx.measureText(fullName).width);
    ctx.save();
    ctx.font = `bold ${nameFontSize}px "SRN-Bold", "DejaVu Sans", Arial, sans-serif`;
    ctx.fillText(fullName, valueX, nameY, nameMaxWidth);
    ctx.restore();
    
    const phone = membership.user.phone || 'N/A';
    const displayPhone = phone !== 'N/A' && phone.length >= 6
      ? phone.slice(0, 2) + '*'.repeat(phone.length - 4) + phone.slice(-2)
      : phone;
    ctx.fillText(displayPhone, valueX, phoneY);

    const rawDisplayId = membership.id.split('-')[0].toUpperCase();
    const displayId = rawDisplayId.length >= 6
      ? rawDisplayId.slice(0, 2) + '*'.repeat(rawDisplayId.length - 4) + rawDisplayId.slice(-2)
      : rawDisplayId;
    ctx.fillText(displayId, idX, idY);

    try {
      let avatarImage = null;
      const defaultAvatar = 'https://upload.wikimedia.org/wikipedia/commons/7/7c/Profile_avatar_placeholder_large.png';
      const avatarUrl = membership.user.avatar || defaultAvatar;
      if (avatarUrl) {
        if (avatarUrl.startsWith('http') || /^data:image\/(png|jpe?g);base64,/.test(avatarUrl)) {
          avatarImage = await loadImage(avatarUrl);
        } else {
          const localPath = path.join(process.cwd(), 'uploads', avatarUrl);
          if (fs.existsSync(localPath)) {
            avatarImage = await loadImage(localPath);
          }
        }
      }
      
      if (avatarImage) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2, true);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatarImage, avatarX - avatarRadius, avatarY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
        ctx.restore();
      }
    } catch (err) {
      console.error('Failed to draw avatar:', err);
    }

    // Pre-calculate Supabase public URL with proper filename
    const downloadFileName = `SRN_ID_Card_${membership.user.firstName || 'Member'}.png`;
    const { data: publicUrlData } = supabase.storage
      .from('id-cards')
      .getPublicUrl(`${membership.id}.png`, {
        download: downloadFileName
      });
      
    const qrData = publicUrlData.publicUrl;
    
    const qrCodeCanvas = createCanvas(170, 170);
    await QRCode.toCanvas(qrCodeCanvas, qrData, { width: 170, margin: 1 });
    
    const qrX = image.width - 220;
    const qrY = image.height - 245;
    
    ctx.drawImage(qrCodeCanvas, qrX, qrY, 170, 170);

    const buffer = canvas.toBuffer('image/png');

    const { data, error } = await supabase.storage
      .from('id-cards')
      .upload(`${membership.id}.png`, buffer, {
        contentType: 'image/png',
        cacheControl: '0', // sent as max-age=0 so the stable URL is revalidated after each regeneration
        upsert: true
      });

    if (error) {
      console.error('Error uploading ID card to Supabase:', error);
      return null;
    }

    console.log(`Successfully generated and uploaded ID card for membership ${membership.id}`);
    return withCacheBuster(publicUrlData.publicUrl);

  } catch (error) {
    console.error('Error generating ID card:', error);
    return null;
  }
};
