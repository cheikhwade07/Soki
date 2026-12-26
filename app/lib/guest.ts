import bcrypt from 'bcrypt';
import postgres from 'postgres';
import { randomBytes, randomUUID } from 'crypto';

const sql = postgres(process.env.POSTGRES_URL!, { ssl: 'require', prepare: false });

// A guest is a user row on a reserved domain under the `.invalid` TLD (RFC 2606),
// which can never resolve and which sign-up refuses, so the domain is a reliable
// marker and needs no extra column or table. `users.created_at` is the expiry clock.
export const GUEST_EMAIL_DOMAIN = 'demo.soki.invalid';
const GUEST_EMAIL_LIKE = `guest-%@${GUEST_EMAIL_DOMAIN}`;
const GUEST_LIFETIME_HOURS = 24;
const DEFAULT_MAX_GUESTS_PER_HOUR = 60;

export function isGuestEmail(email: string) {
  return email.trim().toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);
}

/** Returns null when the account no longer exists. */
export async function getAccountType(userId: string): Promise<'guest' | 'member' | null> {
  const rows = await sql<{ is_guest: boolean }[]>`
    SELECT email LIKE ${GUEST_EMAIL_LIKE} AS is_guest
    FROM users
    WHERE user_id = ${userId}
  `;

  if (rows.length === 0) return null;
  return rows[0].is_guest ? 'guest' : 'member';
}

export async function isGuestUserId(userId: string) {
  return (await getAccountType(userId)) === 'guest';
}

function maxGuestsPerHour() {
  const configured = Number(process.env.GUEST_DEMO_MAX_PER_HOUR);

  return Number.isInteger(configured) && configured > 0
    ? configured
    : DEFAULT_MAX_GUESTS_PER_HOUR;
}

type DemoCard = {
  cardType: 'flashcard' | 'mcq' | 'methodology';
  front: string;
  back: string;
  // Negative means the card is already due, so a visitor can review immediately.
  dueInMinutes: number;
};

type DemoCardDeck = {
  title: string;
  description: string;
  cards: DemoCard[];
};

type DemoDeck =
  | ({ kind: 'cards' } & DemoCardDeck)
  | {
      kind: 'container';
      title: string;
      description: string;
      subdecks: DemoCardDeck[];
    };

const GUEST_DEMO_DECKS: DemoDeck[] = [
  {
    kind: 'cards',
    title: 'Learning Science',
    description: 'How spaced repetition and active recall actually work.',
    cards: [
      {
        cardType: 'flashcard',
        front: 'What is active recall?',
        back: 'Retrieving information from memory on purpose, instead of rereading it. The effort of retrieval is what strengthens the memory.',
        dueInMinutes: -180,
      },
      {
        cardType: 'mcq',
        front: 'When is a review most useful? A) Right after learning B) Just before you would forget C) Once a month D) Only before an exam',
        back: 'B) Just before you would forget. Reviewing at the edge of forgetting gives the largest gain per minute spent.',
        dueInMinutes: -90,
      },
      {
        cardType: 'methodology',
        front: 'Explain how you would plan a week of revision for two exams eight days apart.',
        back: 'Methodology: list the topics per exam, rank them by weight and weakness, spread the weakest topics across the earliest days, and keep the final two days for mixed review only. Reference answer: front-load new material early in the week, interleave the two subjects daily, and finish with a mixed retrieval session rather than rereading notes.',
        dueInMinutes: -15,
      },
    ],
  },
  {
    kind: 'container',
    title: 'Biology 101',
    description: 'A container deck with two study areas inside it.',
    subdecks: [
      {
        title: 'Cell Biology',
        description: 'Core facts about cells and transport.',
        cards: [
          {
            cardType: 'flashcard',
            front: 'What is osmosis?',
            back: 'The movement of water across a selectively permeable membrane, from lower solute concentration to higher solute concentration.',
            dueInMinutes: -45,
          },
          {
            cardType: 'flashcard',
            front: 'Which organelle produces most of a cell\u2019s ATP?',
            back: 'The mitochondrion, through oxidative phosphorylation.',
            dueInMinutes: 60 * 24,
          },
          {
            cardType: 'mcq',
            front: 'Which structure controls what enters and leaves the cell? A) Nucleus B) Ribosome C) Plasma membrane D) Golgi apparatus',
            back: 'C) Plasma membrane.',
            dueInMinutes: 60 * 48,
          },
        ],
      },
      {
        title: 'Genetics',
        description: 'Inheritance and the central dogma.',
        cards: [
          {
            cardType: 'flashcard',
            front: 'State the central dogma of molecular biology.',
            back: 'DNA is transcribed into RNA, and RNA is translated into protein.',
            dueInMinutes: -5,
          },
          {
            cardType: 'flashcard',
            front: 'What is the difference between a genotype and a phenotype?',
            back: 'The genotype is the set of alleles an organism carries. The phenotype is the observable trait those alleles produce, together with the environment.',
            dueInMinutes: 60 * 72,
          },
        ],
      },
    ],
  },
];

type Transaction = postgres.TransactionSql<Record<string, unknown>>;

async function insertDeck(
  transaction: Transaction,
  userId: string,
  parentDeckId: string | null,
  deckKind: 'container' | 'cards',
  title: string,
  description: string,
) {
  const rows = await transaction<{ deck_id: string }[]>`
    INSERT INTO decks (user_id, parent_deck_id, deck_kind, title, description)
    VALUES (${userId}, ${parentDeckId}, ${deckKind}, ${title}, ${description})
    RETURNING deck_id
  `;

  return rows[0].deck_id;
}

async function insertCards(
  transaction: Transaction,
  userId: string,
  deckId: string,
  cards: DemoCard[],
) {
  for (const card of cards) {
    const created = await transaction<{ card_id: string }[]>`
      INSERT INTO cards (deck_id, card_type, front, back)
      VALUES (${deckId}, ${card.cardType}, ${card.front}, ${card.back})
      RETURNING card_id
    `;

    await transaction`
      INSERT INTO review_state (card_id, user_id, due_at, state)
      VALUES (
        ${created[0].card_id},
        ${userId},
        NOW() + make_interval(mins => ${card.dueInMinutes}),
        'new'
      )
    `;
  }
}

async function deleteExpiredGuests() {
  const deleted = await sql`
    DELETE FROM users
    WHERE email LIKE ${GUEST_EMAIL_LIKE}
      AND created_at < NOW() - make_interval(hours => ${GUEST_LIFETIME_HOURS})
    RETURNING user_id
  `;

  return deleted.length;
}

async function countRecentGuests() {
  const rows = await sql<{ count: number }[]>`
    SELECT COUNT(*)::int AS count
    FROM users
    WHERE email LIKE ${GUEST_EMAIL_LIKE}
      AND created_at >= NOW() - make_interval(hours => 1)
  `;

  return rows[0]?.count ?? 0;
}

/**
 * Creates one throwaway guest account with its own sample decks and signs nothing
 * in: the caller owns the session. Returns null when the hourly cap is reached.
 */
export async function createGuestUser(): Promise<{ userId: string; email: string } | null> {
  try {
    const expired = await deleteExpiredGuests();

    if (expired > 0) {
      console.log(`Removed ${expired} expired guest account(s).`);
    }
  } catch (error) {
    // Cleanup is maintenance, not part of the visitor's request.
    console.error('Failed to remove expired guest accounts:', error);
  }

  if ((await countRecentGuests()) >= maxGuestsPerHour()) {
    return null;
  }

  // The password is random, discarded here, and never usable: password login
  // refuses this domain outright.
  const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  const email = `guest-${randomUUID()}@${GUEST_EMAIL_DOMAIN}`;
  let userId = '';

  await sql.begin(async (transaction) => {
    const created = await transaction<{ user_id: string }[]>`
      INSERT INTO users (email, password_hash)
      VALUES (${email}, ${passwordHash})
      RETURNING user_id
    `;

    userId = created[0].user_id;

    for (const deck of GUEST_DEMO_DECKS) {
      const deckId = await insertDeck(
        transaction,
        userId,
        null,
        deck.kind,
        deck.title,
        deck.description,
      );

      if (deck.kind === 'cards') {
        await insertCards(transaction, userId, deckId, deck.cards);
        continue;
      }

      for (const subdeck of deck.subdecks) {
        const subdeckId = await insertDeck(
          transaction,
          userId,
          deckId,
          'cards',
          subdeck.title,
          subdeck.description,
        );

        await insertCards(transaction, userId, subdeckId, subdeck.cards);
      }
    }
  });

  return { userId, email };
}
