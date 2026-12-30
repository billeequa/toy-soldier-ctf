// Package a single double-clickable file. Local file URLs cannot fetch sibling
// modules or sound files reliably, so bundle the code and inline the game audio.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const template = read('index.html');
const audio = new Set();
const mime = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav' };
const bundle = await build({
  entryPoints: ['src/main.js'], bundle: true, write: false, format: 'iife',
  target: 'es2022', minify: true, legalComments: 'inline',
  alias: { '#three': './vendor/three.module.min.js', three: './vendor/three.module.min.js' },
});
const code = bundle.outputFiles[0].text.replace(/"([.][/]assets[/](?:music|sfx)[/][\w.-]+[.](mp3|ogg|wav))"/g,
  (_, file, ext) => {
    audio.add(file);
    return '"data:' + mime[ext] + ';base64,' + readFileSync(file).toString('base64') + '"';
  });
if (!audio.size || code.includes('./assets/music/') || code.includes('./assets/sfx/')) {
  throw Error('Some game audio was not bundled');
}
const html = template
  .replace(/<link rel="stylesheet"[^>]*>\s*<script type="importmap">[\s\S]*?<\/script>/,
    () => '<style>' + read('styles.css') + '</style>')
  .replace('<script type="module" src="./src/main.js"></script>', () => '<script>' + code + '</script>');
if (html.includes('src/main.js') || html.includes('type="importmap"')) throw Error('Unbundled game script');
mkdirSync('dist', { recursive: true });
writeFileSync('dist/Toy-Soldier-CTF.html', html);
copyFileSync('LICENSE', 'dist/LICENSE.txt');
for (const dir of ['music', 'sfx']) copyFileSync('assets/' + dir + '/LICENSE-CC0.txt', 'dist/' + dir + '-credits.txt');
console.log('Built portable Toy-Soldier-CTF.html with', audio.size, 'audio files');
copyFileSync('play.bat', 'dist/play.bat');
copyFileSync('play.py', 'dist/play.py');
writeFileSync('dist/START-HERE.txt', `TOY SOLDIER CTF  /  MP3

Extract this ZIP on each player's computer.
Windows: double-click play.bat. Other systems: open Toy-Soldier-CTF.html.
Keep the HTML file with the launcher. With Python 3, play.bat or python3 play.py
saves crash.log and last-session.log beside the game. Without Python, opening
the HTML directly uses browser downloads for caught errors.

Choose a username. PLAY MATCH works offline with bots.

Online with friends
1. Host chooses map, teams and mode, then HOST GAME > CREATE MATCH.
2. Host chooses COPY CODE and sends the code privately.
3. Friends open their own copy, choose JOIN GAME and paste the code.
4. Host selects START / RESUME. Guests select ENTER MATCH.

A password is optional. Share it separately. Keep the creator's game open.
Players connect directly after an internet rendezvous. Some networks block
direct connections. No public game website or port forwarding is needed.
`);
