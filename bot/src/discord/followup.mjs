const API = 'https://discord.com/api/v10';

// Bearbeitet die ursprüngliche (deferred) Antwort über den Interaction-Webhook.
// Der Interaction-Token reicht als Berechtigung, ein Bot-Token ist nicht nötig.
export async function editOriginal({ applicationId, token, content }, fetchFn = fetch) {
  const res = await fetchFn(`${API}/webhooks/${applicationId}/${token}/messages/@original`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) throw new Error(`Discord ${res.status}: ${await res.text()}`);
}
