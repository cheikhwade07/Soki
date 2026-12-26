import NextAuth from 'next-auth';
import { authConfig } from './auth.config';
import Credentials from 'next-auth/providers/credentials';
import { z } from 'zod';
import type { User } from '@/app/lib/definitions';
import { createGuestUser, isGuestEmail } from '@/app/lib/guest';
import bcrypt from 'bcrypt';
import postgres from 'postgres';

const sql = postgres(process.env.POSTGRES_URL!, { ssl: 'require', prepare: false });

async function getUser(email: string): Promise<User | undefined> {
    try {
        const user = await sql<User[]>`SELECT *
                                       FROM users
                                       WHERE email = ${email}`;
        return user[0];
    } catch (error) {
        console.error('Failed to fetch user:', error);
        throw new Error('Failed to fetch user.');
    }
}
export const { handlers, auth, signIn, signOut } = NextAuth({
    ...authConfig,
    providers: [
        Credentials({
            async authorize(credentials) {
                const parsedCredentials = z
                    .object({ email: z.string().email(), password: z.string().min(6) })
                    .safeParse(credentials);
                if (parsedCredentials.success) {
                    const {email, password} = parsedCredentials.data;
                    // Guest demo accounts hold an unusable random password hash.
                    // Refusing the domain here keeps them off this path entirely.
                    if (isGuestEmail(email)) {
                        console.log('Password login is not available for demo accounts');
                        return null;
                    }
                    const user = await getUser(email);
                    if (!user) return null;
                    const passwordsMatch = await bcrypt.compare(password, user.password_hash);
                    if (passwordsMatch) return { id: user.user_id, email: user.email };
                }
                console.log('Invalid credentials');
                return null;
            },

        }),
        Credentials({
            id: 'guest',
            name: 'Guest demo',
            credentials: {},
            // Takes no input: the account is created here, so a visitor can never
            // ask to be signed in as somebody else.
            async authorize() {
                const guest = await createGuestUser();

                if (!guest) {
                    console.log('Guest demo is at its hourly limit');
                    return null;
                }

                return { id: guest.userId, email: guest.email };
            },
        }),
    ],
    callbacks: {
        async session({ session, token }) {
            if (token.sub && session.user) {
                session.user.id = token.sub;
            }
            return session;
        },
    },

});
