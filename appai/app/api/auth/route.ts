export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const shop = searchParams.get('shop');

  if (!shop) {
    return new NextResponse('Missing shop parameter', { status: 400 });
  }

  const clientId = process.env.SHOPIFY_CLIENT_ID;
  const redirectUri = `${process.env.SHOPIFY_APP_URL}/api/auth/callback`;
  const scopes = process.env.SHOPIFY_SCOPES ?? 'read_themes,write_themes,read_products,write_products';

  const authorizationUrl = `https://${shop}/admin/oauth/authorize?client_id=${clientId}&scope=${scopes}&redirect_uri=${redirectUri}`;

  return NextResponse.redirect(authorizationUrl);
}
