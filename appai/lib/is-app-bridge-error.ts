export function isAppBridgeError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const message = error.message.toLowerCase();

  return (
    error.name.toLowerCase().includes('appbridge') ||
    message.includes('app bridge') ||
    message.includes('shopify global') ||
    message.includes('resourcepicker') ||
    message.includes('resource picker') ||
    message.includes('not defined')
  );
}
