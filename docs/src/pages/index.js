import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';

export default function Home() {
  return (
    <Layout title="Home" description="Documentation for the Swimming native UI framework">
      <main className="container margin-vert--xl">
        <h1>Swimming</h1>
        <p>
          Build native desktop apps with React, on a C++ runtime or on Deno, without a browser
          engine or WebView.
        </p>
        <Link className="button button--primary button--lg margin-right--md" to="/docs/intro">
          Read the documentation
        </Link>
        <Link className="button button--secondary button--lg" to="/docs/deno/tutorial">
          Build an app with Deno
        </Link>
      </main>
    </Layout>
  );
}
