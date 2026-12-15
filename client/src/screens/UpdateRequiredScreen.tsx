import { StatusBar } from "expo-status-bar";
import { Image, Linking, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppButton } from "../components";

type UpdateRequiredScreenProps = {
  storeUrl: string | null;
  installedVersion: string | null;
  minVersion: string;
};

/** Full-screen block shown when this build is older than the server's minimum. No way past it but updating. */
export function UpdateRequiredScreen({ storeUrl, installedVersion, minVersion }: UpdateRequiredScreenProps) {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <Image source={require("../../assets/akanksha-logo.png")} style={styles.logo} resizeMode="contain" />
        <Text style={styles.title}>Update required</Text>
        <Text style={styles.body}>
          A newer version of Capture Akanksha is available. Please update the app to keep using it.
        </Text>
        {storeUrl ? (
          <AppButton label="Update now" onPress={() => void Linking.openURL(storeUrl)} />
        ) : (
          <Text style={styles.body}>Open the app store on your phone and update Capture Akanksha.</Text>
        )}
        <Text style={styles.meta}>
          Installed {installedVersion ?? "unknown"} · Required {minVersion} or newer
        </Text>
      </View>
      <StatusBar style="dark" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#f9f9ff" },
  content: { flex: 1, justifyContent: "center", padding: 24, gap: 16 },
  logo: { width: 180, height: 96, alignSelf: "center", marginBottom: 8 },
  title: { fontSize: 24, fontWeight: "700", color: "#131722", textAlign: "center" },
  body: { fontSize: 15, lineHeight: 22, color: "#495267", textAlign: "center" },
  meta: { fontSize: 12, color: "#8a91a3", textAlign: "center", marginTop: 8 },
});
