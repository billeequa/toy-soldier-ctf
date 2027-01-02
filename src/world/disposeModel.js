// Use only on instance-owned meshes. Materials may reference cached textures.
export function disposeModel(root) {
  const geometries = new Set();
  const materials = new Set();
  root.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (Array.isArray(object.material)) object.material.forEach(material => materials.add(material));
    else if (object.material) materials.add(object.material);
    if (object.isInstancedMesh) object.dispose();
    object.skeleton?.dispose();
  });
  root.removeFromParent();
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) if (!material.userData.shared) material.dispose();
}
