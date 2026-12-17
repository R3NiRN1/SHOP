import type { AuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { getAdminCredentials } from './env';
import { getPrisma } from './prisma';
import { getAuthSecret, hasRuntimeAuthConfig } from './runtime-env';
import { getAdminCredentialFingerprint, safeEqual } from './security';

import { current, identify, staffConfig } from '../shop/staff.mjs';

const staff = staffConfig(process.env);
const ADMIN_SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

export const authOptions: AuthOptions = {
  secret: getAuthSecret() ?? undefined,
  session: { strategy: 'jwt', maxAge: ADMIN_SESSION_MAX_AGE_SECONDS },
  jwt: { maxAge: ADMIN_SESSION_MAX_AGE_SECONDS },
  providers: staff ? [{
    id: 'shop-staff', name: 'Staff and growers', type: 'oauth',
    issuer: staff.issuer,
    wellKnown: staff.issuer + '/.well-known/openid-configuration',
    clientId: staff.clientId, clientSecret: process.env.SHOP_CLIENT_SECRET,
    authorization: { params: { scope: 'openid', acr_values: staff.acr } },
    idToken: true, checks: ['pkce', 'state', 'nonce'],
    profile(claims) {
      const member = identify(staff, claims);
      if (!member) throw new Error('Staff access denied');
      return { id: claims.sub, name: member.alias, email: null };
    },
  }] : process.env.SHOP_AUTH ? [] : [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!hasRuntimeAuthConfig()) return null;

        const email = credentials?.email?.trim().toLowerCase() ?? '';
        const password = credentials?.password ?? '';
        const { email: adminEmail, password: adminPassword } = getAdminCredentials();

        if (!safeEqual(email, adminEmail) || !safeEqual(password, adminPassword)) return null;

        const prisma = getPrisma();
        const user = await prisma.user.upsert({
          where: { email },
          update: { role: 'ADMIN' },
          create: { email, role: 'ADMIN' },
        });
        return { id: user.id, email: user.email, name: user.name, role: user.role };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, account, profile }) {
      if (staff || process.env.SHOP_AUTH || token.staffStamp) {
        delete token.role;
        delete token.adminCredentialFingerprint;
        if (account?.provider === 'shop-staff' && profile && account.providerAccountId === profile.sub) {
          const member = identify(staff, profile);
          if (!member) throw new Error('Invalid staff identity');
          token.staffSubject = account.providerAccountId;
          token.staffStamp = member.stamp;
        }
        return token;
      }
      const currentFingerprint = getAdminCredentialFingerprint();

      if (user?.role) {
        token.role = user.role;
        token.adminCredentialFingerprint = currentFingerprint ?? undefined;
      }

      if (
        token.role === 'ADMIN' &&
        (!currentFingerprint ||
          !token.adminCredentialFingerprint ||
          !safeEqual(token.adminCredentialFingerprint, currentFingerprint))
      ) {
        delete token.role;
        delete token.adminCredentialFingerprint;
      }

      return token;
    },
    async session({ session, token }) {
      if (staff || process.env.SHOP_AUTH || token.staffStamp) {
        const member = current(staff, token.staffSubject, token.staffStamp);
        session.role = member?.role;
        session.staffAlias = member?.alias;
        session.growerId = member?.growerId;
      } else session.role = token.role;
      return session;
    },
  },
};
