// @expo/vector-icons en los tests de jsdom: el ícono es una fuente nativa; acá alcanza
// con dejar el nombre y el color a la vista.
export default function Icon({
  name,
  color,
  size,
}: {
  name: string;
  color?: string;
  size?: number;
}) {
  return <span data-icon={name} data-color={color} data-size={size} />;
}
