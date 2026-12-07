import { createContext, useContext } from 'react';
import type { PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import { ServerRail } from './ServerRail';

const InsideServerFrame = createContext(false);

/** Keep the actual rail mounted while only the workspace content changes. */
export function ServerFrame({
  serverId,
  children,
}: PropsWithChildren<{ serverId: string }>) {
  return (
    <View style={styles.frame}>
      <ServerRail activeServerId={serverId} />
      <InsideServerFrame.Provider value={true}>
        <View style={styles.content}>{children}</View>
      </InsideServerFrame.Provider>
    </View>
  );
}

/** Standalone screens still include their rail, without nesting rails in the app. */
export function ServerRailSlot({ serverId }: { serverId: string }) {
  return useContext(InsideServerFrame) ? null : (
    <ServerRail activeServerId={serverId} />
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, flexDirection: 'row' },
  content: { flex: 1 },
});
