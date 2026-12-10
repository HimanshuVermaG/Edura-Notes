import express from 'express';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import User from '../models/User.js';
import { authMiddleware } from '../middleware/authMiddleware.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';

function toUserResponse(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role || 'user',
    picture: user.picture || '',
  };
}

router.post('/google', async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential || !GOOGLE_CLIENT_ID) {
      return res.status(400).json({ message: 'Google Sign-In is not configured or credential is missing' });
    }
    const client = new OAuth2Client(GOOGLE_CLIENT_ID);
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub) {
      return res.status(401).json({ message: 'Invalid Google token' });
    }
    // Accounts are linked, and ADMIN_EMAIL is promoted, by email address, so
    // only trust an address Google has verified.
    if (!payload.email || payload.email_verified !== true) {
      return res.status(401).json({ message: 'Google account email is not verified' });
    }
    const googleId = payload.sub;
    const email = (payload.email || '').trim().toLowerCase();
    const name = (payload.name || payload.email || 'User').trim();
    const picture = payload.picture || '';

    let user = await User.findOne({ googleId });
    if (user) {
      if (user.name !== name || user.picture !== picture) {
        user.name = name;
        user.picture = picture;
        await user.save();
      }
    } else {
      user = await User.findOne({ email });
      if (user) {
        // Google just proved who owns this email; a password set at signup was
        // never verified and could belong to someone who squatted the address.
        user.password = undefined;
        user.googleId = googleId;
        user.name = name;
        user.picture = picture;
        await user.save();
      } else {
        user = await User.create({
          googleId,
          email,
          name,
          picture,
          role: 'user',
        });
      }
    }

    const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (adminEmail && email === adminEmail && user.role !== 'admin') {
      user.role = 'admin';
      await user.save();
    }

    const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: toUserResponse(user),
    });
  } catch (err) {
    if (err.message && err.message.includes('Token used too late')) {
      return res.status(401).json({ message: 'Google token expired' });
    }
    res.status(401).json({ message: err.message || 'Google Sign-In failed' });
  }
});

router.post('/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email and password are required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    const existing = await User.findOne({ email });
    if (existing) return res.status(400).json({ message: 'Email already registered' });
    const user = await User.create({ name, email, password });
    const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });
    res.status(201).json({
      token,
      user: { _id: user._id, name: user.name, email: user.email, role: user.role || 'user' },
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Signup failed' });
  }
});

router.post('/signin', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const emailNorm = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: emailNorm });
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: { _id: user._id, name: user.name, email: user.email, role: user.role || 'user' },
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Signin failed' });
  }
});

router.get('/me', authMiddleware, (req, res) => {
  const u = req.user.toObject ? req.user.toObject() : { ...req.user };
  delete u.password;
  res.json({ user: { ...u, role: u.role || 'user', picture: u.picture || '' } });
});
router.put('/profile', authMiddleware, async (req, res) => {
  try {
    const { name, bio, socialLinks } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    
    if (name) user.name = name;
    if (bio !== undefined) user.bio = bio;
    if (socialLinks) {
      if (socialLinks.github !== undefined) user.socialLinks.github = socialLinks.github;
      if (socialLinks.linkedin !== undefined) user.socialLinks.linkedin = socialLinks.linkedin;
      if (socialLinks.twitter !== undefined) user.socialLinks.twitter = socialLinks.twitter;
      if (socialLinks.website !== undefined) user.socialLinks.website = socialLinks.website;
    }
    
    await user.save();
    
    const u = user.toObject();
    delete u.password;
    res.json({ user: { ...u, role: u.role || 'user', picture: u.picture || '' } });
  } catch (err) {
    console.error('[authRoutes] /profile error:', err);
    res.status(500).json({ message: 'Failed to update profile' });
  }
});

export default router;
