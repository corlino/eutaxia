/** Where people can report something or ask about their data. Set in Vercel, never in the code. */
const CONTACT: string = import.meta.env.VITE_CONTACT ?? '';

/** Privacy and reporting. Every line must match what server/ and marks.ts really do. */
export function Notice({ close }: { close: () => void }) {
  return (
    <div className="over notice" role="dialog" aria-label="Privacy and reporting">
      <article>
        <h1>Privacy and reporting</h1>
        <h2>What other people can see</h2>
        <p>Drawings, forum names and forum posts are public, and are kept with no end date. There are no accounts, so nobody can edit or delete them from inside the library. Do not post anything private.</p>
        <p>Copying the location of a book you searched for, or of a room you reached from there, saves your search words with the code. Anyone who has the code can see them. Searching for words or a title sends nothing.</p>
        <h2>What is saved about you</h2>
        <ul>
          <li>The time of each drawing, post and code.</li>
          <li>A scrambled form of your network address, only when you save something. It limits how much one person can post, it is not linked to what you saved, and it is cleared after it expires.</li>
          <li>On your own device: your most recent drawings.</li>
        </ul>
        <p>There are no cookies or ads. Vercel runs this site and Neon stores its data. Like any web host, Vercel handles your network address to deliver the page.</p>
        <p>Vercel also counts visits for us. It notes the time, the site that linked you here, your rough location, and your kind of device, browser and system. To count each visitor once a day, it makes a scrambled code from your request and discards it within 24 hours. The count is not linked to your name or anything you draw, post or search for.</p>
        <h2>Report or remove something</h2>
        {CONTACT ? (
          <p>Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. For a drawing, include the room’s address or a copied code. For a post, include its name and first words.</p>
        ) : (
          <p>No contact address has been set up yet.</p>
        )}
        <button type="button" autoFocus onClick={close}>Back</button>
      </article>
    </div>
  );
}
