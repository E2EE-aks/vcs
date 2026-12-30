package ks.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "KsWidget")
public class KsWidgetPlugin extends Plugin {
    private String pending = "";

    private void read(Intent i) {
        String a = i == null ? null : i.getStringExtra("ksAtt");
        if (a != null) { pending = a; i.removeExtra("ksAtt"); }
    }
    @Override public void load() { read(getActivity().getIntent()); }
    @Override protected void handleOnNewIntent(Intent i) { super.handleOnNewIntent(i); read(i); }

    @PluginMethod public void take(PluginCall call) {
        JSObject r = new JSObject(); r.put("att", pending); pending = ""; call.resolve(r);
    }

    public static class Widget extends AppWidgetProvider {
        @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
            String p = c.getPackageName();
            RemoteViews v = new RemoteViews(p, c.getResources().getIdentifier("ks_att_widget", "layout", p));
            String[][] b = { { "ks_p", "P" }, { "ks_a", "A" }, { "ks_h", "H" } };
            for (int n = 0; n < b.length; n++) {
                Intent i = c.getPackageManager().getLaunchIntentForPackage(p);
                i.putExtra("ksAtt", b[n][1]);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                v.setOnClickPendingIntent(c.getResources().getIdentifier(b[n][0], "id", p),
                    PendingIntent.getActivity(c, 700 + n, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            }
            m.updateAppWidget(ids, v);
        }
    }
}
