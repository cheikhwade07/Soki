// app/api/signup/route.ts
import bcrypt from 'bcrypt';
import postgres from 'postgres';
import { z } from 'zod';
import { isGuestEmail } from '@/app/lib/guest';


const sql = postgres(process.env.POSTGRES_URL!, { ssl: 'require', prepare: false });

export async function POST(request: Request) {
    try {
        const body = await request.json();

        const parsed = z
            .object({ email: z.string().email(), password: z.string().min(6) })
            .safeParse(body);

        if (!parsed.success) {
            return Response.json({ error: 'Invalid email or password (min 6 chars).' }, { status: 400 });
        }

        const { email, password } = parsed.data;

        // The demo domain is reserved for throwaway guest accounts, which are
        // deleted after a day. Nobody should be able to park a real account there.
        if (isGuestEmail(email)) {
            return Response.json({ error: 'That email domain is reserved.' }, { status: 400 });
        }

        // Check if user already exists
        const existing = await sql`SELECT user_id FROM users WHERE email = ${email}`;
        if (existing.length > 0) {
            return Response.json({ error: 'Email already in use.' }, { status: 409 });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        await sql`
      INSERT INTO users (email, password_hash)
      VALUES (${email}, ${hashedPassword})
    `;

        return Response.json({ message: 'Account created.' }, { status: 201 });
    } catch (error) {
        console.error('Signup error:', error);
        return Response.json({ error: 'Something went wrong.' }, { status: 500 });
    }
}
