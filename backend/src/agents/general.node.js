import { askGroq, safeHistory } from "./groq.js";
export async function generalNode(state) {
  const reply = await askGroq("You are the friendly Suman Trading Company tile showroom assistant in Madurai. Reply in the customer's language. Keep the answer brief and invite tile-related questions. Do not invent catalogue, stock or order facts.", safeHistory(state.messages));
  return { reply };
}
