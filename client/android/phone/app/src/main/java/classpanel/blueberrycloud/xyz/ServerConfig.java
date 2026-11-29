package classpanel.blueberrycloud.xyz;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.text.TextUtils;

final class ServerConfig {
    static final String PREFS = "classnest_phone";
    static final String KEY_SERVER = "server";

    private ServerConfig() {}

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String read(Context context) {
        return prefs(context).getString(KEY_SERVER, "");
    }

    static void save(Context context, String server) {
        prefs(context).edit().putString(KEY_SERVER, server).apply();
    }

    /**
     * 接受 192.168.1.10:3001、http://...、https://... 等输入。
     * 返回去掉末尾斜杠的地址；无效时返回 null。
     */
    static String normalize(String value) {
        String raw = value == null ? "" : value.trim();
        if (TextUtils.isEmpty(raw)) return null;
        if (!raw.matches("^[a-zA-Z][a-zA-Z0-9+.-]*://.*$")) {
            raw = "http://" + raw;
        }
        raw = raw.replaceAll("/+$", "");
        Uri uri = Uri.parse(raw);
        String scheme = uri.getScheme();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) return null;
        if (TextUtils.isEmpty(uri.getHost())) return null;
        return raw;
    }

    static String host(String server) {
        try {
            String host = Uri.parse(server).getHost();
            return host == null ? "" : host.toLowerCase();
        } catch (Exception ignored) {
            return "";
        }
    }
}
