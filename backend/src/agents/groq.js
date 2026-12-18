import { client, MODEL } from "../ai.js";

export async function askGroq(system, messages, temperature = 0.2) {
  if (!client) throw new Error("GROQ_API_KEY is not configured on the backend.");
  const completion = await client.chat.completions.create({
    model: MODEL,
    messages: [{ role: "system", content: system }, ...messages],
    temperature,
  });
  return completion.choices?.[0]?.message?.content?.trim() || "I couldn't prepare a response. Please try again.";
}

export function latestUserMessage(messages = []) {
  return [...messages].reverse().find((m) => m.role === "user")?.content || "";
}

export function safeHistory(messages = [], limit = 12) {
  return messages.filter((m) => ["user", "assistant"].includes(m.role) && typeof m.content === "string")
    .slice(-limit).map(({ role, content }) => ({ role, content: content.slice(0, 3000) }));
}
