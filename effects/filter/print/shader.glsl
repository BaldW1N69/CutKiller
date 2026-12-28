vec3 drawn(vec2 p, vec3 c, float m) {
  vec3 q = pow(vivid(soft(p, 2.5), 1.35), vec3(0.62)); float k = 1.0 - max(q.r, max(q.g, q.b)); vec3 i = (1.0 - q - k) / max(0.02, 1.0 - k);
  vec3 paper = vec3(0.97, 0.95, 0.9);
  paper *= mix(vec3(1.0), vec3(0.0, 0.66, 0.91), dots(p, 8.0, 0.26, i.r)); paper *= mix(vec3(1.0), vec3(0.9, 0.08, 0.48), dots(p, 8.0, 1.31, i.g));
  paper *= mix(vec3(1.0), vec3(1.0, 0.89, 0.06), dots(p, 8.0, 0.0, i.b)); return paper * mix(vec3(1.0), vec3(0.09), dots(p, 8.0, 0.785, k * 0.8));
}
