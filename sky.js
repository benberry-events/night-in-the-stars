/* A Night in the Stars — the guest screen's sky, drawn by the graphics chip (WebGL).

   It redraws starfield.png from three small pieces, so it is sharp at any screen size and much lighter to load:
   - assets/sky-map.png: the sky averaged into 16×16 blocks (top half: colour; bottom half: how grainy each block is),
   - STARS below: the stars measured from starfield.png (position, glow size, brightness, colour),
   - a grain made in the shader.
   On wide screens the sky is reframed (a little squeezed) so the blue glow at the top still shows.
   The "now singing" card and the line-up rows get their own crops of the same sky, as before.
   Without WebGL, <html> gets .sky-img and styles.css falls back to starfield.png. */
(function () {
  'use strict';
  const root = document.documentElement;
  const probe = document.createElement('canvas');
  const ok = !!(window.WebGLRenderingContext && (() => { try { return probe.getContext('webgl'); } catch (e) { return null; } })());
  root.classList.add(ok ? 'sky-gl' : 'sky-img');
  if (!ok) { window.Sky = { paint() {} }; return; }

  // x, y in starfield.png pixels (1952 × 2732), brightness above the sky, half-glow radius, colour.
  const RAW = [[28.3,79,35,2.39,90,112,131],[1075.6,108.1,59,2.52,57,86,126],[1232,156.3,56,2.11,55,68,95],[1121.2,163.2,43,3.34,40,68,97],[1041.8,181.5,34,2.52,25,71,113],[1371.5,187.2,98,1.78,99,110,133],[1713.9,198.7,81,6.43,122,123,132],[1536.7,239.4,40,2.33,45,55,71],[1112.4,258.8,43,2.59,36,67,101],[1693.1,287.8,55,2.11,59,74,89],[386.8,294.2,137,2.76,236,207,175],[1671.6,314.9,38,2.11,44,54,68],[1603.6,354.3,57,2.03,58,75,91],[1177,385.5,188,2.88,191,207,228],[823,416.4,132,2.59,196,185,172],[892.5,440.8,52,2.33,75,96,127],[364.4,469.5,34,6.41,99,101,111],[783.1,515.1,44,3.04,70,95,119],[144.8,612.1,40,4.44,96,100,110],[1662,625.8,73,4.95,90,92,103],[692.7,654.8,52,3.14,84,96,117],[1185.9,730.1,68,6.05,83,108,135],[177.7,746.2,162,3.91,210,216,222],[936.5,802.2,111,3.04,131,147,159],[1700,834.3,237,4.75,255,255,255],[596.3,835.7,107,2.46,135,147,162],[417.7,947.2,107,2.71,136,148,162],[1784,1002.8,161,2.99,180,185,192],[366.5,1063.9,29,4.44,62,66,78],[256,1142.4,130,3.29,159,169,181],[1538.8,1226,113,2.59,131,138,151],[1784.3,1449.1,161,3.14,181,183,187],[795.3,1487.1,159,3.57,173,166,174],[1667.3,1493.4,37,5.92,62,64,77],[161.2,1526.4,238,4.48,255,255,255],[212.5,1615.7,51,2.52,53,63,77],[169,1657.1,58,3.34,65,70,83],[145.6,1669.6,49,2.82,52,62,76],[306.2,1700,145,2.93,157,157,161],[1661.3,1783.6,215,4.15,230,231,232],[155.9,1795.6,59,2.52,65,70,83],[374.3,1852,51,2.88,57,63,77],[1003.5,1910.2,41,2.65,44,54,67],[1338,1923,123,2.52,131,135,143],[1750.7,1923.3,142,2.76,157,158,162],[1760.6,1938.9,67,5.01,84,86,97],[205.7,1950.9,193,3.39,206,206,208],[1003.4,1956.7,122,3.09,132,133,140],[609.9,1969.8,57,3.78,65,69,80],[207.3,2140.5,67,6.15,94,98,108],[1881.3,2171.9,42,1.78,47,57,72],[1815.4,2203.8,86,3.24,95,104,117],[222.3,2404.4,81,2.03,85,97,109],[1815.6,2415.6,46,1.95,49,64,80],[101.4,2419.8,40,5.53,69,59,61],[1242.7,2488.6,43,6.31,44,65,79],[1682.9,2521.2,85,6.18,120,122,131],[1807.8,2590.4,51,2.03,52,72,89],[613.3,2617.3,43,3.95,48,52,72],[1594.7,2617.3,41,2.19,39,58,77],[190.7,2621,50,1.95,58,65,74],[595.6,2655.2,41,1.95,46,55,71],[1416.8,2665.8,79,2.52,87,96,114],[817.5,2667.4,104,4.26,120,122,132],[386.3,2685.5,96,2.19,102,113,123],[1433.7,2706.3,76,1.87,68,97,120]];
  // In design units (the 976 × 1366 Figma frame).
  const STARS = RAW.map((s) => ({ x: s[0] / 2, y: s[1] / 2, sig: s[3] / 2 / 1.177, a: Math.min(1, 0.35 + s[2] / 160), c: [s[4] / 255, s[5] / 255, s[6] / 255] }));

  const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const FS = `precision highp float;
uniform sampler2D uMap; uniform vec2 uTex; uniform vec2 uA; uniform vec2 uC; uniform float uH;
uniform vec4 uS[80]; uniform vec3 uSC[80]; uniform int uN;
vec4 cubic(float v){vec4 n=vec4(1.,2.,3.,4.)-v;vec4 s=n*n*n;float x=s.x;float y=s.y-4.*s.x;float z=s.z-4.*s.y+6.*s.x;float w=6.-x-y-z;return vec4(x,y,z,w)*(1./6.);}
vec3 tap(vec2 t,float hf){t.y=clamp(t.y,.5,uTex.y-.5);return texture2D(uMap,vec2(t.x/uTex.x,(t.y+hf*uTex.y)/(2.*uTex.y))).rgb;}
vec3 bicubic(vec2 tc,float hf){tc-=.5;vec2 f=fract(tc);tc-=f;vec4 xc=cubic(f.x);vec4 yc=cubic(f.y);
 vec4 c=tc.xxyy+vec2(-.5,1.5).xyxy;vec4 s=vec4(xc.xz+xc.yw,yc.xz+yc.yw);vec4 o=c+vec4(xc.yw,yc.yw)/s;
 float sx=s.x/(s.x+s.y);float sy=s.z/(s.z+s.w);
 return mix(mix(tap(o.yw,hf),tap(o.xw,hf),sx),mix(tap(o.yz,hf),tap(o.xz,hf),sx),sy);}
float hash(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
void main(){
 vec2 P=vec2(gl_FragCoord.x,uH-gl_FragCoord.y);
 vec2 F=uA*P+uC;
 vec2 tc=F/8.;
 vec3 col=bicubic(tc,0.);
 float sd=bicubic(tc,1.).r;
 vec2 g=F/2.2; vec2 gi=floor(g); vec2 gf=fract(g); gf=gf*gf*(3.-2.*gf);
 float vn=mix(mix(hash(gi),hash(gi+vec2(1.,0.)),gf.x),mix(hash(gi+vec2(0.,1.)),hash(gi+vec2(1.,1.)),gf.x),gf.y);
 col+=((vn-.5)*5.2+(hash(gl_FragCoord.xy)-.5)*1.6)*sd/50.;
 col*=vec3(.8,.78,.83);
 for(int i=0;i<80;i++){ if(i>=uN) break; vec4 s=uS[i]; vec2 d=P-s.xy; float q=dot(d,d)/(2.*s.z*s.z); if(q>14.) continue;
  col=mix(col,uSC[i],clamp(exp(-q)*s.w,0.,1.)); }
 gl_FragColor=vec4(col,1.);}`;

  const canvas = document.createElement('canvas');
  canvas.className = 'sky';
  canvas.setAttribute('aria-hidden', 'true');
  let gl = null, u = {}, mapSize = null, last = '', wanted = null;

  function fail() { root.classList.remove('sky-gl'); root.classList.add('sky-img'); canvas.remove(); window.Sky = { paint() {} }; }

  function setup(img) {
    gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, alpha: false });
    if (!gl) throw new Error('no webgl');
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
    ['uMap', 'uTex', 'uA', 'uC', 'uH', 'uS', 'uSC', 'uN'].forEach((n) => { u[n] = gl.getUniformLocation(pr, n); });
    mapSize = [img.naturalWidth, img.naturalHeight / 2];
    gl.uniform1i(u.uMap, 0); gl.uniform2f(u.uTex, mapSize[0], mapSize[1]);
  }

  // m maps a device pixel to design units: design = (a, b) * pixel + (c, d).
  function draw(w, h, m) {
    canvas.width = w; canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(u.uA, m.a, m.b); gl.uniform2f(u.uC, m.c, m.d); gl.uniform1f(u.uH, h);
    const k = Math.min(Math.abs(m.a), Math.abs(m.b)), s = new Float32Array(320), c = new Float32Array(240);
    STARS.forEach((st, i) => {
      let sig = st.sig / k, a = st.a;
      if (sig < 0.6) { a *= (sig / 0.6) ** 2; sig = 0.6; }      // tiny stars would flicker between pixels
      s.set([(st.x - m.c) / m.a, (st.y - m.d) / m.b, sig, a], i * 4); c.set(st.c, i * 3);
    });
    gl.uniform4fv(u.uS, s); gl.uniform3fv(u.uSC, c); gl.uniform1i(u.uN, STARS.length);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function render(o) {
    const q = window.devicePixelRatio || 1, W = innerWidth, H = innerHeight;
    // The card and the rows: their crops of the sky, at their real pixel size (same crops as the old CSS backgrounds).
    const T = o.s * q, R = o.s * (o.wide ? 1.15 : 1) * q, rowW = o.wide ? 678 : 752;
    draw(Math.max(1, Math.round(729 * T)), Math.max(1, Math.round(206 * T)), { a: -(976 / 1046) / T, b: -(1366 / 1464) / T, c: (729 + 195) * 976 / 1046, d: (206 + 598) * 1366 / 1464 });
    root.style.setProperty('--sky-card', `url(${canvas.toDataURL()})`);
    draw(Math.max(1, Math.round(rowW * R)), Math.max(1, Math.round(112 * R)), { a: (976 / 1076) / R, b: (1366 / 795) / R, c: 201 * 976 / 1076, d: 324 * 1366 / 795 });
    root.style.setProperty('--sky-row', `url(${canvas.toDataURL()})`);
    // The whole screen last, so the canvas keeps it.
    let m;
    if (o.wide) { const kx = 976 / W, ky = Math.min(kx * 1.6, 1336 / H); m = { a: kx / q, b: ky / q, c: 0, d: 30 }; }
    else { const k = 1 / Math.max(W / 976, H / 1366); m = { a: k / q, b: k / q, c: (976 - W * k) / 2, d: (1366 - H * k) / 2 }; }
    draw(Math.round(W * q), Math.round(H * q), m);
  }

  // Called by app.js each time the guest screen is drawn or resized. o = { wide, s }.
  function paint(display, o) {
    if (display && canvas.parentNode !== display) display.prepend(canvas);
    wanted = o;
    if (!gl) return;                                    // the colour map is still loading; it paints when it arrives
    const key = [innerWidth, innerHeight, window.devicePixelRatio, o.wide, o.s].join();
    if (key === last) return;
    last = key;
    try { render(o); } catch (e) { console.error(e); fail(); }
  }

  const img = new Image();
  img.onload = () => {
    try { setup(img); } catch (e) { console.error(e); fail(); return; }
    if (wanted) { last = ''; paint(null, wanted); }
  };
  img.onerror = fail;
  img.src = 'assets/sky-map.png';
  window.Sky = { paint };
})();
