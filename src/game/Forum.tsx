import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LIMITS, type Post } from '../../server/shared.ts';
import { api } from './api.ts';

const say = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

/** Posts are fetched once, when the player logs in, and do not update while they read. */
export function useForum(loggedIn: boolean) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loggedIn) return;
    let current = true;
    setBusy(true);
    api.posts().then((page) => {
      if (!current) return;
      setPosts(page.posts);
      setMore(page.more);
    }, (error) => current && setProblem(say(error))).finally(() => current && setBusy(false));
    return () => {
      current = false;
    };
  }, [loggedIn]);

  return {
    posts, more, problem, busy,
    async older() {
      setBusy(true);
      setProblem('');
      try {
        const page = await api.posts(posts.at(-1)?.id);
        setPosts((shown) => [...shown, ...page.posts]);
        setMore(page.more);
      } catch (error) {
        setProblem(say(error));
      } finally {
        setBusy(false);
      }
    },
    async write(name: string, message: string): Promise<boolean> {
      setBusy(true);
      setProblem('');
      try {
        const { post } = await api.post(name, message);
        setPosts((shown) => [post, ...shown]);
        return true;
      } catch (error) {
        setProblem(say(error));
        return false;
      } finally {
        setBusy(false);
      }
    },
  };
}

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function Forum({ name, forum }: { name: string; forum: ReturnType<typeof useForum> }) {
  const [message, setMessage] = useState('');
  const posts = useRef<HTMLDivElement>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!message.trim() || !(await forum.write(name, message))) return;
    setMessage('');
    posts.current?.scrollTo(0, 0); // where the new post is
  };
  return (
    <div className="forum">
      <form onSubmit={(event) => void submit(event)}>
        <p>Posting as <strong>{name}</strong></p>
        <textarea aria-label="Message" placeholder="Write a message" rows={2} maxLength={LIMITS.messageLength} value={message} onChange={(event) => setMessage(event.target.value)} />
        <button disabled={forum.busy || !message.trim()}>Post</button>
      </form>
      <p role="status">{forum.problem || (forum.busy ? 'Loading…' : forum.posts.length ? '' : 'Nobody has posted yet.')}</p>
      <div className="posts" ref={posts} role="region" aria-label="Posts" tabIndex={0}>
        <ol>
          {forum.posts.map((post) => (
            <li key={post.id}>
              <div>
                <strong>{post.name}</strong>
                <time dateTime={post.at}>{WHEN.format(new Date(post.at))}</time>
              </div>
              <p>{post.message}</p>
            </li>
          ))}
        </ol>
        {forum.more && <button type="button" disabled={forum.busy} onClick={() => void forum.older()}>Older posts</button>}
      </div>
    </div>
  );
}
