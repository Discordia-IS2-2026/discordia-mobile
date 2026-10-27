// Imágenes importadas como módulo: Metro las resuelve al id del asset (lo que espera
// <Image source>). En los tests (Vite) llegan como URL, que el host de prueba ignora.
declare module "*.png" {
  const source: number;
  export default source;
}
