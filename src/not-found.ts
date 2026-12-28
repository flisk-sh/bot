// The answer to a wrong address: the shared header and a link to the front page. Programs that ask for an API get their own answer.
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found · Flisk Bot</title>
<link rel="stylesheet" href="https://flisk.si/assets/fonts/flisk-sans.css?v=1">
<style>:root{color-scheme:light dark}body{margin:0;font:400 17px/1.5 "Flisk Sans",system-ui,sans-serif}main{max-width:34rem;margin:20vh auto;padding:0 20px}h1{font-weight:450;letter-spacing:-.016em;line-height:1.2}a{color:inherit}</style>
<script src="https://flisk.si/assets/bar.js" defer></script>
</head>
<body>
<main>
<h1>Page not found</h1>
<p>There is no page at this address.</p>
<p><a href="/">Go to the front page</a></p>
</main>
</body>
</html>
`;

export function notFoundPage(method: string): Response {
  return new Response(method === 'HEAD' ? null : PAGE, {
    status: 404,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; script-src https://flisk.si https://flisk.sh; style-src 'unsafe-inline' https://flisk.si; font-src https://flisk.si https://raw.githubusercontent.com; img-src https://flisk.si; connect-src https://analytics.flisk.si; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}
