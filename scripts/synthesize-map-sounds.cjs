// Original Foley and ambience, generated offline. Run with FFmpeg after npm run tools.
// Spoken lines are separate rendered voice assets, unaffected by this script.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const root = path.resolve(__dirname, '..');
const ffmpeg = process.env.FFMPEG || (process.platform === 'win32' ? path.join(root, '.tools/media/ffmpeg/ffmpeg.exe') : 'ffmpeg');
const dir = path.join(root, 'ui/assets/map-sounds');
mkdirSync(dir, { recursive: true });
const rate = 32000, tau = Math.PI * 2;
const sin = cycles => Math.sin(tau * cycles);
function render(id, duration, loop, synth) {
  let seed = [...id].reduce((s, c) => s * 31 + c.charCodeAt(0) | 0, 37);
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const size = Math.round(duration * rate);
  const pcm = new Float32Array(size);
  function layer(at, length, sample) {
    const offset = Math.round(at * rate), count = Math.round(length * rate);
    let slow = 0, low = 0, mid = 0;
    for (let i = 0; i < count; i++) {
      if (!loop && offset + i >= size) break;
      const white = rand() * 2 - 1;
      slow += .013 * (white - slow);
      low += .065 * (white - low);
      mid += .41 * (white - mid);
      pcm[(offset + i) % size] += sample(i / rate, i / count, white, slow * 10, (low - slow) * 6, (mid - low) * 2, white - mid);
    }
  }
  function strike(at, f, gain, decay, harmonics = [1, 2.007, 3.013]) {
    harmonics.forEach((ratio, i) => layer(at, decay * 6, t =>
      sin(f * ratio * t) * gain / (i + 1) * Math.min(1, t * 500) * Math.exp(-t * (1 + i * .7) / decay)));
  }
  const scatter = (n, fn) => { for (let i = 0; i < n; i++) fn(rand() * duration, rand(), rand(), i); };
  const air = (low, mid, high) => layer(0, duration, (t, x, w, s, b, m, h) =>
    (low * s + mid * b + high * (m + h * .6)) * (.78 + .15 * sin(x * 4) + .07 * sin(x * 11)));
  synth({ layer, strike, rand, scatter, air });
  let peak = .001, power = 0;
  for (const v of pcm) { peak = Math.max(peak, Math.abs(v)); power += v * v; }
  const gain = Math.min(1.9 / peak, (loop ? .115 : .13) / Math.sqrt(power / size));
  for (let i = 0; i < size; i++) {
    const ramp = Math.min(1, i / 130, (size - i - 1) / (loop ? 130 : 800));
    pcm[i] = Math.tanh(pcm[i] * gain) * .85 * ramp;
  }
  const result = spawnSync(ffmpeg, ['-v','error','-y','-f','f32le','-ar',String(rate),'-ac','1','-i','pipe:0',
    '-map_metadata','-1','-b:a','80k',path.join(dir,id+'.mp3')], { input: Buffer.from(pcm.buffer), windowsHide: true });
  if (result.status) throw Error(result.stderr.toString());
  if (result.error) throw result.error;
}
const ambient = (id, fn) => render(id, 14, true, fn);
const fx = (id, duration, fn) => render(id, duration, false, fn);
ambient('fire', ({ air, layer, scatter }) => {
  air(.58,.19,.055);
  scatter(360,(at,a,b) => layer(at,.08,(t,x,w,s,l,m) => (w + m + l) * (a ** 4 * 4 + .24) * Math.exp(-t * (84 + 470*b))));
});
ambient('rain', ({ air, layer, scatter }) => {
  air(.27,.4,.56);
  scatter(2300,(at,a,b) => layer(at,.042,(t,x,w,s,l,m) => (m*.7+sin((520+3000*b)*t)) * a*a * Math.exp(-t*114)));
});
ambient('surf', ({ layer }) => layer(0,14,(t,x,w,s,l,m) =>
  (s*.8+l*.34) * (.7+.32*sin(3*x)) + m*.53 * (.55+.44*sin(3*x-.18))**2));
for (const id of ['river','cave']) ambient(id,({ air, scatter, layer }) => {
  const cave = id === 'cave';
  air(.22,cave ? .03 : .38,cave ? .006 : .19);
  scatter(cave ? 9 : 1200,(at,a,b) => {
    for (let i=0;i<(cave?5:1);i++) layer(at+i*.16,.19,t => sin((380+950*b+1200*t)*t) *
      Math.exp(-t*(cave?25:70)) * Math.min(1,t*600) * a * .56**i * (cave?1.6:.35));
  });
});
ambient('forest',({ air, scatter, layer }) => {
  air(.33,.12,.08);
  scatter(17,(at,a,b) => {
    for (let i=0;i<3;i++) layer(at+.16*i,.13,(t,x) => sin((1750+1300*a)*t + (10+18*b)*sin(.55*x)) * sin(x*.5)**2 * (.12+.16*b));
  });
});
ambient('night',({ air, layer }) => {
  air(.3,.035,.022);
  for (let i=0;i<40;i++) for(let k=0;k<4;k++) layer(i*.35+k*.047,.032,(t,x) =>
    sin(4210*t + .25*sin(64*t))*sin(x*.5)*(.2+.15*sin(i/10)));
});
ambient('wind',({ air, layer }) => {
  air(.8,.14,.025);
  layer(0,14,(t,x) => sin(304*t+34*sin(x*3)) * (.22+.18*sin(3*x)) + sin(126*t+5*sin(x*5))*.2);
});
ambient('smith',({ air, strike }) => {
  air(.4,.16,.034);
  for(const at of [0,1,2,4.2,4.6,7,8,9,11,11.5]) strike(at,605,1.4,.4,[1,1.52,2.83,4.93]);
});
ambient('clock',({ layer, strike }) => {
  for(let i=0;i<14;i++){
    layer(i,.06,(t,x,w,s,l,m) => (m+l)*Math.exp(-125*t));
    strike(i,530+200*(i%2),.57,.025);
  }
});
ambient('shrine',({ strike, layer }) => {
  [132,198,264,330,396].forEach((f,i) => layer(0,14,(t,x)=>sin(f*t)*(.5+.45*sin(x*(i+1)))/(i+1)));
  [528,792,660,396].forEach((f,i) => strike(.4+i*3.5,f,.32,1.25,[1,2.03,3.14]));
});
ambient('portal',({ air, layer, scatter, strike }) => {
  air(.19,.12,.02);
  layer(0,14,(t,x) => sin(t*115+2*sin(x*11))*.36 + sin(t*230+4*sin(x*9))*.16);
  scatter(70,(at,a,b) => strike(at,460*[1,1.5,2,3][Math.floor(a*4)],b*.13,.27));
});
ambient('engine',({ air, layer }) => {
  air(.35,.08,.008);
  layer(0,14,(t,x) => sin(t*75)*.4+sin(t*151)*.23+sin(t*299+sin(x*18))*.14);
});
ambient('station',({ air, layer }) => {
  air(.27,.14,.028);
  layer(0,14,t=>sin(t*110)*.17+sin(t*165)*.08);
  [1,1.2,6.6,10,10.3].forEach((at,i) => layer(at,.12,(t,x)=>sin((810+175*(i%2))*t)*sin(.5*x)**2*.38));
});
fx('knock',1.8,({ strike, layer }) => [0,.3,.65].forEach(at => {
  strike(at,120,1,.065,[1,1.7,3.32]);
  layer(at,.05,(t,x,w,s,l)=>l*Math.exp(-t*190));
}));
fx('bells',6,({ strike }) => strike(.06,327,1,1.4,[1,1.183,1.48,2.08,2.61,3.98,5.12]));
fx('thunder',6,({ layer }) => {
  for (const at of [0,.14,.49,1.17,2.26]) layer(at,4,(t,x,w,s,l,m) =>
    (s+.68*l*Math.exp(-4*t)+m*Math.exp(-11*t)) * Math.exp(-1.2*t) / (at+1));
});
fx('unlock',1,({ strike, layer }) => [0,.23,.35,.41].forEach((at,i) => {
  strike(at,670-104*i,.56,.054,[1,1.61,2.9]);
  layer(at,.06,(t,x,w,s,l,m)=> (m+l)*Math.exp(-t*90));
}));
fx('secret',3,({ strike }) => [392,587,784,988,1175].forEach((f,i) => strike(i*.108,f,.5,.58)));
fx('step',3.2,({ layer }) => {
  for (let i=0;i<6;i++) layer(i*.49,.36,(t,x,w,s,l,m)=>(s+.2*l+.2*m)*(.8*Math.exp(-t*26)+.3*Math.exp(-Math.abs(t-.1)*18)));
});
for (const open of [false,true]) fx(open?'book-open':'page-turn',open?1.08:.65,({ layer, rand }) => {
  // Paper sliding and fine creases under tension, with a softened cover thud.
  const at = open ? .31 : .018;
  layer(at,.47,(t,x,w,s,l,m,h) => (.42*l+.48*m+.07*h) * sin(.5*x)**1.45 *
    (.55+.39*sin(1.67*x)+.065*sin(23*x)) * (.87+.13*sin(x*41)));
  for(let i=0;i<135;i++){
    const x=rand(), gain=rand()*.41*sin(.5*x);
    layer(at+.42*x,.017,(t,z,w,s,l,m) => gain*(l+m*.56)*Math.exp(-t*430));
  }
  if(open) layer(.035,.52,(t,x,w,s,l,m) =>
    (l*.57+s*.29+.18*sin(t*(148+81*x)+.18*sin(x*35)))*sin(.5*x)**2*(.6+.31*sin(12*x)+.2*sin(37*x)));
  layer(at+.41,.29,(t,x,w,s,l,m)=>(s*(open?.97:.29)+l*.35+m*.19)*Math.exp(-t*(open?23:48)));
});
