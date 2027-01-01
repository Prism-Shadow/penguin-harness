/** The built viewer, put into the script by build.ts. */
declare module "virtual:map-kit/viewer" {
  const viewer: { script: string; style: string };
  export default viewer;
}
