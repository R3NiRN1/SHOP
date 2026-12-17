import type { Role } from '@prisma/client';
import type { DefaultSession } from 'next-auth';

declare module 'next-auth' {
  interface Session extends DefaultSession {
    growerId?: string;
    staffAlias?: string;
    role?: Role;
  }

  interface User {
    role?: Role;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    staffStamp?: string;
    staffSubject?: string;
    role?: Role;
    adminCredentialFingerprint?: string;
  }
}
