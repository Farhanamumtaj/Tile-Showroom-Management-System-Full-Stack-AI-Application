import 'dotenv/config';
import Groq from 'groq-sdk';
export const client = process.env.GROQ_API_KEY ? new Groq() : null; // reads GROQ_API_KEY automatically
export const MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
