const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const ytDlpVersion = '2026.11.23';
// The provider retains the last build of each month for two years.
const ffmpegRelease = 'autobuild-2026-11-30-12-45';
const ffmpegArchive = 'ffmpeg-n9.1-7-gb19b76de55-win64-lgpl-shared-9.1.zip';
const ffmpegHash = '6a8af335105d39a89a4314b03d913e5e2d37a54301ba3c88e9d4a02b04fdced7';
const ytDlpAssets = {
  'win32-x64': 'yt-dlp.exe',
  'darwin-x64': 'yt-dlp_macos',
  'darwin-arm64': 'yt-dlp_macos',
  'linux-x64': 'yt-dlp_linux',
  'linux-arm64': 'yt-dlp_linux_aarch64',
};
async function get(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const request = new URL(url);
      if (attempt) request.searchParams.set('retry', String(Date.now()));
      const response = await fetch(request, {
        headers: { 'User-Agent': 'DM-Screen-Build' },
        signal: AbortSignal.timeout(180_000)
      });
      if (response.ok) return response;
      await response.body?.cancel();
      throw new Error(`${response.status} ${url}`);
    } catch (error) {
      if (attempt >= 2) throw error;
      await delay(1000 * (attempt + 1));
    }
  }
}
async function prepareYtDlp(dir) {
  const platform = `${process.platform}-${process.arch}`;
  const assetName = ytDlpAssets[platform];
  if (!assetName) throw new Error(`Нет сборки yt-dlp для ${platform}`);
  const release = `https://github.com/yt-dlp/yt-dlp/releases/download/${ytDlpVersion}`;
  const sums = await (await get(`${release}/SHA2-256SUMS`)).text();
  const rows = sums.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/));
  const expected = rows.find(([, name]) => name?.replace(/^\*/, '') === assetName)?.[0];
  const bytes = Buffer.from(await (await get(`${release}/${assetName}`)).arrayBuffer());
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (!expected || actual !== expected) throw new Error('Контрольная сумма yt-dlp не совпала');
  const destination = path.join(dir, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  await fs.writeFile(destination, bytes);
  if (process.platform !== 'win32') await fs.chmod(destination, 0o755);
  await fs.writeFile(path.join(dir, 'VERSION.txt'), `${ytDlpVersion}\nSHA256 ${actual}\nhttps://github.com/yt-dlp/yt-dlp\n`);
  const license = await (await get(`https://raw.githubusercontent.com/yt-dlp/yt-dlp/${ytDlpVersion}/LICENSE`)).text();
  await fs.writeFile(path.join(dir, 'yt-dlp-LICENSE.txt'), license);
  await fs.writeFile(path.join(dir, 'SOURCE.txt'), `Unmodified official yt-dlp binary (${assetName}).\nCorresponding source for version ${ytDlpVersion}:\nhttps://github.com/yt-dlp/yt-dlp/archive/refs/tags/${ytDlpVersion}.tar.gz\nBuild and dependencies: https://github.com/yt-dlp/yt-dlp/tree/${ytDlpVersion}/bundle\nLicense details: https://github.com/yt-dlp/yt-dlp/tree/${ytDlpVersion}#license\n`);
  console.log(`yt-dlp ${ytDlpVersion}: SHA256 verified`);
}
async function prepareFfmpeg(dir) {
  const source = `https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/${ffmpegRelease}/${ffmpegArchive}`;
  const staging = path.resolve(dir, '..', 'ffmpeg-build');
  await fs.mkdir(staging, { recursive: true });
  const archive = path.join(staging, ffmpegArchive);
  let bytes = await fs.readFile(archive).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const matches = buffer => buffer && createHash('sha256').update(buffer).digest('hex') === ffmpegHash;
  if (!matches(bytes)) {
    bytes = Buffer.from(await (await get(source)).arrayBuffer());
    if (!matches(bytes)) throw new Error('Контрольная сумма FFmpeg не совпала');
    await fs.writeFile(archive, bytes);
  }
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  const members = execFileSync(tar, ['-tf', archive], { encoding: 'utf8' }).split(/\r?\n/);
  const files = members.filter(name =>
    /^[\w.-]+\/(?:bin\/(?:ffmpeg\.exe|[\w-]+\.dll)|(?:LICENSE|COPYING|README)[\w.-]*)$/i.test(name));
  if (!files.some(name => name.endsWith('/ffmpeg.exe')) || !files.some(name => name.endsWith('.dll'))) {
    throw new Error('В архиве отсутствует FFmpeg или его библиотеки');
  }
  execFileSync(tar, ['-xf', archive, '-C', staging, ...files], { windowsHide: true });
  const target = path.join(dir, 'ffmpeg');
  await fs.mkdir(target, { recursive: true });
  for (const member of files) await fs.copyFile(path.join(staging, member), path.join(target, path.basename(member)));
  const version = execFileSync(path.join(target, 'ffmpeg.exe'), ['-version'], { encoding: 'utf8', windowsHide: true });
  const encoders = execFileSync(path.join(target, 'ffmpeg.exe'), ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true });
  if (!encoders.includes('libmp3lame')) throw new Error('В сборке FFmpeg отсутствует кодек MP3');
  await fs.writeFile(path.join(target, 'BUILD.txt'), `${version}\nArchive: ${source}\nSHA256 ${ffmpegHash}\nBuild scripts: https://github.com/FFmpeg-Builds/FFmpeg-Builds\nFFmpeg source: https://github.com/FFmpeg/FFmpeg/tree/b19b76de55\n`);
  console.log('FFmpeg: SHA256 verified, MP3 encoder available');
}
(async () => {
  const dir = path.resolve(__dirname, '..', '.tools', 'media');
  await fs.mkdir(dir, { recursive: true });
  await Promise.all([prepareYtDlp(dir), process.platform === 'win32' && prepareFfmpeg(dir)]);
})().catch(e => { console.error(e.message); process.exit(1); });
