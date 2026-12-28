vec3 drawn(vec2 p, vec3 c, float m) {
  float l = clamp(luma(soft(p, 6.0)) * 1.12, 0.0, 1.0); l = max(l, 0.0);
  vec3 r = mix(vec3(0.02, 0.0, 0.16), vec3(0.42, 0.0, 0.62), smoothstep(0.0, 0.25, l)); r = mix(r, vec3(0.93, 0.13, 0.33), smoothstep(0.22, 0.48, l));
  r = mix(r, vec3(1.0, 0.62, 0.05), smoothstep(0.45, 0.7, l)); return mix(r, vec3(1.0, 0.98, 0.75), smoothstep(0.68, 0.96, l));
}
