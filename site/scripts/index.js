const root = document.documentElement;
const stage = document.getElementById('logoStage');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let pointer; // where the cursor or finger is, empty while it is not on the page

document.getElementById('year').textContent = new Date().getFullYear();

window.addEventListener('pointermove', (event) => { pointer = event; }, { passive: true });
root.addEventListener('pointerleave', () => { pointer = undefined; });

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ alpha: true });
} catch {
  // No WebGL: the flat logo in index.html stays
}

if (renderer) {
  const texture = new THREE.TextureLoader().load(
    stage.querySelector('.logo').src,
    () => startScene(renderer, texture),
    undefined,
    // Browsers keep the PNG away from WebGL when index.html is opened from a folder: use the same logo, drawn
    () => startScene(renderer, new THREE.CanvasTexture(drawLogo())),
  );
}

// Copy of sites/images/•V•.png at twice its size. Its outline sits on a grid of 22.1px.
function drawLogo() {
  const paint = document.createElement('canvas').getContext('2d');
  const outline = new Path2D('M0 0 2 2 0 4 1 5 3 3 6 6 0 12-6 6-4 4 1 9 4 6 3 5 1 7-3 3ZM-4.5 9.5l1 1-1 1-1-1ZM4.5 9.5l1 1-1 1-1-1Z');
  paint.canvas.width = paint.canvas.height = 800;
  paint.fillStyle = '#191919';
  paint.fillRect(0, 0, 800, 800);
  paint.setTransform(44.2, 0, 0, 44.2, 400, 161);
  paint.fillStyle = '#121212';
  paint.fill(outline);
  paint.setTransform(44.2, 0, 0, 44.2, 400, 107);
  paint.fillStyle = '#fff';
  paint.fill(outline);
  return paint.canvas;
}

// The ball has radius 1 and sits in the middle of the world, above the floor
function startScene(renderer, logo) {
  const FLOOR = -1.3;
  const DISTANCE = 5; // from the camera to the ball
  const ABOVE = .24; // how far the camera looks down on the ball, in radians

  const canvas = renderer.domElement;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, .1, 60);

  logo.colorSpace = THREE.SRGBColorSpace;
  logo.anisotropy = 8;

  // The colors of --rainbow as a strip that wraps around every circle
  const paint = document.createElement('canvas').getContext('2d');
  paint.canvas.width = 512;
  paint.canvas.height = 1;
  const gradient = paint.createLinearGradient(0, 0, 512, 0);
  getComputedStyle(root).getPropertyValue('--rainbow').split(',')
    .forEach((color, i, all) => gradient.addColorStop(i / (all.length - 1), color.trim()));
  paint.fillStyle = gradient;
  paint.fillRect(0, 0, 512, 1);
  const rainbow = new THREE.CanvasTexture(paint.canvas);
  rainbow.colorSpace = THREE.SRGBColorSpace;
  rainbow.wrapS = THREE.RepeatWrapping;
  rainbow.minFilter = THREE.LinearFilter;

  // What the floor reflects: the ball and its circles, seen from where the camera is mirrored below the floor
  const mirror = new THREE.WebGLRenderTarget(512, 512, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const below = new THREE.PerspectiveCamera(40, 1, 1, 12);

  const shared = {
    logo: { value: logo },
    rainbow: { value: rainbow },
    mirror: { value: mirror.texture },
    below: { value: new THREE.Matrix4() },
    turn: { value: 0 }, // how far the rainbow has turned
  };

  // Ball: a square that always faces the camera, with a perfect ball calculated for every pixel of it
  const ball = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: `
      varying vec3 way, middle;
      void main() {
        middle = (viewMatrix * vec4(modelMatrix[3].xyz, 1.)).xyz;
        way = middle + position;
        gl_Position = projectionMatrix * vec4(way, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D logo, rainbow;
      uniform mat4 modelMatrix;
      uniform float turn;
      varying vec3 way, middle;
      void main() {
        vec3 ray = normalize(way);
        float near = dot(ray, middle), inside = 1. - dot(middle, middle) + near * near; // 0 on the outline
        float alpha = clamp(inside / fwidth(inside) + .5, 0., 1.);
        vec3 n = normalize(ray * (near - sqrt(max(inside, 0.))) - middle) * mat3(viewMatrix), v = -ray * mat3(viewMatrix);
        float edge = 1. - clamp(dot(n, v), 0., 1.);

        vec3 spot = n * mat3(modelMatrix); // on the ball itself
        float far = length(spot.xy);
        vec3 print = texture2D(logo, .5 + spot.xy * atan(far, spot.z) / max(far, .0001) / 2.15).rgb; // the logo spans 2.15 radians

        float light = max(dot(n, vec3(-.27, .5, .82)), 0.);
        float gloss = max(dot(n, vec3(-.46, .73, .5)), 0.);
        vec3 glow = texture2D(rainbow, vec2(atan(n.y, n.x) / 6.2831853 + turn, .5)).rgb;
        vec3 color = print * (.2 + light);
        color += pow(gloss, 90.) * .35 + pow(gloss, 12.) * .04;
        color += glow * pow(edge, 5.) * 1.3;
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  }));
  ball.renderOrder = -1;

  // Circles of light: a ribbon that always faces the camera, with a bright line in the middle of a soft glow.
  // tail 0: a closed ring with two white glints. tail 1: a comet that fades out behind its head.
  const circle = (radius, glow, line, tail) => new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1, 1024, 1),
    new THREE.ShaderMaterial({
      uniforms: {
        rainbow: shared.rainbow, radius: { value: radius }, glow: { value: glow }, line: { value: line / glow }, tail: { value: tail },
      },
      vertexShader: `
        uniform float radius, glow;
        varying vec3 at, way;
        void main() {
          vec2 spot = vec2(cos(uv.x * 6.2831853), sin(uv.x * 6.2831853));
          vec4 place = modelViewMatrix * vec4(spot * radius, 0., 1.);
          vec3 along = normalMatrix * vec3(-spot.y, spot.x, 0.), ray = normalize(place.xyz); // along: direction of the circle at this point
          vec3 across = cross(along, ray);
          float size = length(across), facing = dot(normalMatrix[2], ray);
          at = vec3(uv.x, uv.y * 2. - 1., min(size * 4., 1.)); // z: fades out where the circle points at the camera
          // In a sharp bend the inside of the ribbon stops before it folds over itself, which would leave stray dots
          if (at.y * facing < 0.) at.y *= min(.8 * radius * size * size * size / abs(facing * glow * at.z), 1.);
          place.xyz += across / max(size, .25) * at.y * glow;
          way = place.xyz;
          gl_Position = projectionMatrix * place;
        }`,
      fragmentShader: `
        uniform sampler2D rainbow;
        uniform float line, tail;
        varying vec3 at, way;
        void main() {
          float off = abs(at.y), lap = at.x;
          float core = 1. - smoothstep(line * .4, line * 1.6, off);
          float behind = fract(lap * 2.); // distance behind a glint
          float glint = pow(1. - behind, 14.) + smoothstep(.985, 1., behind);
          float trail = .1 + .9 * lap * lap * (1. - smoothstep(.97, 1., lap));
          float white = mix(.1 + glint * .9, pow(lap, 12.) * .8, tail);
          vec3 color = mix(texture2D(rainbow, vec2(lap, .5)).rgb, vec3(1.), core * white);

          vec3 middle = viewMatrix[3].xyz; // of the ball
          float near = dot(normalize(way), middle), inside = 1. - dot(middle, middle) + near * near;
          float hidden = clamp(inside / fwidth(inside) + .5, 0., 1.) * step(near, length(way)); // behind the ball
          gl_FragColor = vec4(color, (core + pow(1. - off * off, 2.) * .3) * mix(1., trail, tail) * at.z * at.z * (1. - hidden));
          #include <colorspace_fragment>
        }`,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const ring = circle(1.1, .13, .016, 0);

  // [circle, slope, seconds for the comet to go around, seconds for the whole orbit to go around the ball, start]
  const orbits = [
    [circle(1.42, .11, .009, 1), .8, 7, 12, 0],
    [circle(1.6, .11, .009, 1), .65, -9, -16, 2.1],
    [circle(1.78, .11, .009, 1), .5, 12, 21, 4.2],
  ];
  orbits.forEach(([mesh]) => { mesh.rotation.order = 'YXZ'; });

  const head = new THREE.Group(); // ball and ring, turned to where the camera rests
  head.rotation.x = -ABOVE;
  head.add(ball, ring);
  const world = new THREE.Group(); // everything the floor reflects
  world.add(head, ...orbits.map(([mesh]) => mesh));

  // Floor: adds a blurred reflection, light from the ring and thin tile lines to the page background
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: `
      varying vec3 place;
      void main() {
        place = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D mirror, rainbow;
      uniform mat4 below;
      uniform float turn;
      varying vec3 place;
      void main() {
        float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        vec4 spot = below * vec4(place, 1.);
        vec2 at = spot.xy / spot.w * .5 + .5;
        vec3 shine = vec3(0.);
        if (max(abs(at.x - .5), abs(at.y - .5)) < .5) {
          vec3 way = place - cameraPosition;
          float height = max(dot(place.xz, cameraPosition.xz), 0.) * way.y / dot(way.xz, cameraPosition.xz); // of the thing reflected here, above the floor
          float blur = .004 + height * .02;
          for (int i = 0; i < 6; i++) {
            float angle = (noise + float(i) * .381966) * 6.2831853;
            shine += textureLod(mirror, at + vec2(cos(angle), sin(angle)) * sqrt((float(i) + .5) / 6.) * blur, log2(1. + blur * 300.)).rgb;
          }
          shine *= .12 * exp(-height * 1.5);
        }
        float away = dot(place.xz, place.xz);
        vec3 light = texture2D(rainbow, vec2(atan(${FLOOR.toFixed(2)}, place.x) / 6.2831853 + turn, .5)).rgb / (1. + away * .7);
        vec2 tile = place.xz * .9, thin = fwidth(tile), line = abs(fract(tile - .5) - .5) / thin;
        float lines = (1. - min(min(line.x, line.y), 1.)) * (1. - smoothstep(.15, .6, max(thin.x, thin.y)));
        vec3 color = shine + light * .1 + lines * (light * .35 + .012);
        gl_FragColor = vec4(color * exp(-away * .018), 0.);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (noise - .5) / 255.;
      }`,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  floor.position.y = FLOOR;
  floor.renderOrder = -2;
  scene.add(world, floor);

  canvas.className = 'scene';
  canvas.setAttribute('aria-hidden', 'true');
  document.querySelector('.page').prepend(canvas);

  const side = { x: 0, y: 0, speedX: 0, speedY: 0 }; // how far the camera has moved, in radians
  let last = performance.now();
  let time = 0;

  const draw = (now) => {
    const delta = Math.min((now - last) / 1000, .1);
    last = now;
    time += delta * (reduceMotion.matches ? .5 : 1);

    // The camera circles the ball, away from the cursor, so the logo turns towards the cursor.
    // A spring starts softly, swings slightly past it and settles.
    const box = stage.getBoundingClientRect();
    const toX = pointer ? pointer.clientX - box.left - box.width / 2 : 0;
    const toY = pointer ? pointer.clientY - box.top - box.height / 2 : 0;
    const reach = Math.hypot(toX, toY, box.height) / (reduceMotion.matches ? .25 : .5);
    side.speedX += ((toX / reach - side.x) * 45 - side.speedX * 9.5) * delta;
    side.speedY += ((toY / reach * .6 - side.y) * 45 - side.speedY * 9.5) * delta;
    side.x += side.speedX * delta;
    side.y += side.speedY * delta;
    camera.position.setFromSphericalCoords(DISTANCE, Math.PI / 2 - ABOVE - side.y, -side.x);
    camera.lookAt(0, 0, 0);
    below.position.set(camera.position.x, FLOOR * 2 - camera.position.y, camera.position.z);
    below.lookAt(0, 0, 0);
    below.updateMatrixWorld();
    shared.below.value.multiplyMatrices(below.projectionMatrix, below.matrixWorldInverse);

    ring.rotation.z = -time * Math.PI / 3; // 6 seconds per turn
    shared.turn.value = time / 6;
    orbits.forEach(([mesh, slope, comet, around, start]) => {
      mesh.rotation.set(slope - Math.PI / 2, start + time * Math.PI * 2 / around, time * Math.PI * 2 / comet);
    });

    // Put the ball exactly where the flat logo is
    const page = canvas.getBoundingClientRect();
    const unit = box.height * .39 / 1.02; // pixels per unit of the world, next to the ball
    camera.fov = Math.atan(page.height / 2 / unit / DISTANCE) * 360 / Math.PI;
    camera.aspect = page.width / page.height;
    camera.setViewOffset(
      page.width, page.height,
      page.width / 2 - (box.left - page.left + box.width / 2), page.height / 2 - (box.top - page.top + box.height / 2),
      page.width, page.height,
    );

    floor.visible = false;
    renderer.setRenderTarget(mirror);
    renderer.render(scene, below);
    floor.visible = true;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  };

  new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    draw(performance.now()); // resizing empties the canvas
  }).observe(canvas);
  renderer.setAnimationLoop(draw);

  root.classList.add('is-3d');
  canvas.addEventListener('webglcontextlost', () => root.classList.remove('is-3d'));
  canvas.addEventListener('webglcontextrestored', () => root.classList.add('is-3d'));
}
