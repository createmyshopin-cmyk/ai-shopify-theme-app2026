export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { encrypt } from '@/lib/crypto';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const shop = searchParams.get('shop');
  const code = searchParams.get('code');
  const hmac = searchParams.get('hmac');

  if (!shop || !code || !hmac) {
    return new NextResponse('Missing required parameters', { status: 400 });
  }

  // HMAC Validation
  const map = new Map(searchParams.entries());
  map.delete('hmac');
  const message = Array.from(map.entries())
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('&');

  const generatedHmac = crypto
    .createHmac('sha256', process.env.SHOPIFY_CLIENT_SECRET!)
    .update(message)
    .digest('hex');

  if (generatedHmac !== hmac) {
    return new NextResponse('HMAC verification failed.', { status: 400 });
  }

  try {
    const tokenResponse = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: process.env.SHOPIFY_CLIENT_ID,
        client_secret: process.env.SHOPIFY_CLIENT_SECRET,
        code,
      }),
    });

    const tokenData = await tokenResponse.json();
    const accessToken = tokenData.access_token;

    if (!accessToken) {
      return new NextResponse('Failed to retrieve access token', { status: 400 });
    }

    const encryptedToken = encrypt(accessToken);

    await prisma.shops.upsert({
      where: { shop_id: shop },
      update: { token: encryptedToken, shop_url: shop },
      create: { shop_id: shop, shop_url: shop, token: encryptedToken },
    });

    return NextResponse.redirect(`${process.env.SHOPIFY_APP_URL}?shop=${shop}`);
  } catch (error) {
    console.error('OAuth Callback Error:', error);
    return new NextResponse('Internal Server Error during Auth', { status: 500 });
  }
}
