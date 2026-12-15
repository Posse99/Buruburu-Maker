

const VERTEX_SHADER_SRC = `
  attribute vec2 aPosition;
  varying vec2 vTexCoord;

  void main() {
    vTexCoord = aPosition * 0.5 + 0.5;
    vTexCoord.y = 1.0 - vTexCoord.y;
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;


const FRAGMENT_SHADER_SRC = `
  precision highp float;

  uniform sampler2D uImage;
  uniform vec2 uResolution;
  uniform vec2 uImageSize;
  uniform float uTime;
  uniform float uNoiseSize;
  uniform float uNoiseSizeB;
  uniform float uNoiseSizeS;
  uniform float uTimeOffsetSize;
  uniform float uIntensity;

  varying vec2 vTexCoord;
  //

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);

    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));

    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
      v += amp * valueNoise(p);
      p *= 2.03;
      amp *= 0.5;
    }
    return v;
  }

  vec2 ImgUv(vec2 sUv) {
    float canvasAspect = uResolution.x / uResolution.y;
    float imageAspect = uImageSize.x / uImageSize.y;

    vec2 centered = sUv - 0.5;
    if (canvasAspect > imageAspect) {
      centered.x *= canvasAspect / imageAspect;
    } else {
      centered.y *= imageAspect / canvasAspect;
    }
    vec2 imgUv = centered + 0.5;
    imgUv.y = 1.0 - imgUv.y;
    return imgUv;
  }


  float getEdgeMask(vec2 baseImgUv) {
    float margin = 0.05;
    float mx = smoothstep(0.0, margin, baseImgUv.x) * smoothstep(1.0, 1.0 - margin, baseImgUv.x);
    float my = smoothstep(0.0, margin, baseImgUv.y) * smoothstep(1.0, 1.0 - margin, baseImgUv.y);
    return clamp(mx * my, 0.0, 1.0);
  }

  void main() {
    vec2 screenPos = gl_FragCoord.xy;
    vec2 screenUv = screenPos / uResolution;
    vec2 baseImgUv = ImgUv(screenUv);

    if (baseImgUv.x < 0.0 || baseImgUv.x > 1.0 || baseImgUv.y < 0.0 || baseImgUv.y > 1.0) {
      gl_FragColor = vec4(0.04, 0.05, 0.07, 1.0);
      return;
    }

    float edgeMask = getEdgeMask(baseImgUv);
    float finalCol1 = 0.0;


    float smallFreq = uNoiseSize * 5.0;
    float smolNU = fbm(screenPos * smallFreq + vec2(uTime * 0.0015, -uTime * 0.0011)) * uNoiseSizeS;
    float smolNV = fbm(screenPos * smallFreq + vec2(-uTime * 0.0012, uTime * 0.0017) + 20.0) * uNoiseSizeS;
    vec2 smolNoise = (vec2(smolNU, smolNV) - 0.5) * 2.0;

    float midFreq = uNoiseSize * 0.1;
    float midNU = fbm(screenPos * midFreq + vec2(uTime * 0.01, uTime * 0.0004)) * uNoiseSizeB;
    float midNV = fbm(screenPos * midFreq + vec2(-uTime * 0.01, -uTime * 0.0007) + 12.0) * uNoiseSizeB;
    vec2 midNoise = (vec2(midNU, midNV) - 0.5) * 0.1;


    float bigFreq = uNoiseSize * 1.0;
    float bigNU = fbm(screenPos * bigFreq + vec2(uTime * 0.0006, uTime * 0.0004)) * uNoiseSizeB;
    float bigNV = fbm(screenPos * bigFreq + vec2(-uTime * 0.0005, -uTime * 0.0007) + 50.0) * uNoiseSizeB;
    vec2 bigNoise = (vec2(bigNU, bigNV) - 0.5) * 2.0;

    vec2 combinedNoise = smolNoise * 0.55 + bigNoise * 0.45 - midNoise;

    vec2 timeOffset = vec2(sin(uTime * 0.002), cos(uTime * 0.002)) * (uIntensity * 0.25) * uTimeOffsetSize;
    vec2 offset = (combinedNoise * uIntensity + timeOffset) * edgeMask;
    vec2 warpedScreenUv = clamp(screenUv + offset, 0.0, 1.0);

    vec2 sampleUv = clamp(ImgUv(warpedScreenUv), 0.0, 1.0);



    gl_FragColor = texture2D(uImage, sampleUv);
  }
`;
