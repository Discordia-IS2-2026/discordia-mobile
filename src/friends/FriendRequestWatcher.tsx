import { useEffect } from "react";
import { Alert } from "react-native";

import { useFriends } from "@discordia/core";

import { useNav } from "../navigation";

/**
 * Aviso en vivo de una solicitud de amistad nueva (US Amigos), igual que el de
 * reportes. FriendsProvider lo dispara con `friend.updated` request_received del
 * socket de notificaciones, ya con el perfil de quien la mandó. Si ya está en la
 * pantalla de Amigos no avisa: la lista se actualiza sola.
 *
 * No renderiza nada: va una sola vez, adentro de la navegación.
 */
export function FriendRequestWatcher() {
  const { onIncomingRequest } = useFriends();
  const { route, go } = useNav();
  const onFriends = route.name === "friends";

  useEffect(
    () =>
      onIncomingRequest((user) => {
        if (onFriends) return;
        Alert.alert("Solicitud de amistad", `${user.name} te envió una solicitud de amistad.`, [
          { text: "Después", style: "cancel" },
          { text: "Ver", onPress: () => go({ name: "friends", tab: "pending" }) },
        ]);
      }),
    [onIncomingRequest, onFriends, go],
  );

  return null;
}
