// Explicit dependencies prevent cold-cache import/reload races in isolated harnesses.
export const browserTestVite = name => ({
  cacheDir: `.tmp/vite-${name}`,
  optimizeDeps: {
    entries: [], noDiscovery: true, holdUntilCrawlEnd: false,
    include: ['react', 'react-dom/client', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime',
      '@cloudbase/js-sdk/storage', '@cloudbase/wx-cloud-client-sdk', 'read-excel-file/browser', 'ts-fsrs',
      'three', 'three/addons/controls/OrbitControls.js', 'three/addons/environments/RoomEnvironment.js',
      'three/addons/libs/meshopt_decoder.module.js', 'three/addons/lights/RectAreaLightUniformsLib.js', 'three/addons/loaders/GLTFLoader.js']
  }
})
