import { contactRuntimeState } from '../lib/runtime-env';

export function profile() {
  const env = process.env;
  return {
    name: env.SHOP_NAME || 'SHOP',
    label: env.SHOP_LABEL || 'Catalogue',
    title: env.SHOP_TITLE || 'Browse our collection',
    intro: env.SHOP_INTRO || 'Choose items to request by email.',
    policy: env.SHOP_POLICY || 'Contact us for availability and delivery details.',
    theme: env.SHOP_THEME || 'forest',
    email: contactRuntimeState().email,
  };
}
