// Swaps the emulator's Firestore rules during a test. Emulator only.
async function loadFirestoreRules(project, content) {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error('Emulator only.');
  const res = await fetch(`http://${host}/emulator/v1/projects/${project}:securityRules`, {
    method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } })
  });
  if (!res.ok) throw new Error('Rules reload failed: ' + await res.text());
}
module.exports = { loadFirestoreRules };
