
import { Router } from 'express';
import { OAuth2Client } from 'google-auth-library';
import prisma from '../lib/prisma.js';
import { sign, requireAuth } from '../auth.js';

const router = Router();
const google = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

router.post('/google', async (req, res) => {
  try {
    const ticket = await google.verifyIdToken({
      idToken: req.body.credential,
      audience: process.env.GOOGLE_CLIENT_ID
    });

    const {
      email,
      name,
      picture,
      email_verified
    } = ticket.getPayload();

    if (!email_verified) {
      return res.status(400).json({
        error: 'Google email is not verified.'
      });
    }

    const normalizedEmail = email.toLowerCase();

    // Find existing customer or create a new one.
    const customer = await prisma.customer.upsert({
      where: {
        email: normalizedEmail
      },
      update: { name },
      create: {
        email: normalizedEmail,
        name
      }
    });

    const admin = (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .includes(normalizedEmail);

    const user = {
      email: normalizedEmail,
      name,
      picture,
      admin,
      marketingOptIn: customer.marketingOptIn
    };

    res.json({
      token: sign(user),
      user
    });

  } catch (error) {
    console.error('Google login error:', error);

    res.status(500).json({
      error: 'Google sign-in failed. Please try again.'
    });
  }
});

router.post('/marketing-consent', requireAuth, async (req, res) => {
  try {
    const optedIn = req.body?.optedIn;
    if (typeof optedIn !== 'boolean') return res.status(400).json({ error: 'Choose yes or no for promotional email consent.' });
    const customer = await prisma.customer.update({ where: { email: String(req.user.email).toLowerCase() }, data: { marketingOptIn: optedIn, marketingConsentAt: new Date() }, select: { marketingOptIn: true } });
    res.json({ marketingOptIn: customer.marketingOptIn });
  } catch (error) { console.error('Marketing consent update failed:', error); res.status(500).json({ error: 'Unable to save email preference.' }); }
});

export default router;
