package ks.batt;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.os.BatteryManager;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Scanner;

/* Battery alert on WhatsApp that works WITHOUT opening the app.
   - The app hands over the server address and the login it already has with set().
   - Charger connected (system broadcast) -> "Charger connected" message.
   - While charging, a small check every 2 minutes (every 10 minutes when not charging, as a back-up) sees when the battery
     reaches 100% / "full" -> "Battery full" message.  Each message is sent once per charge.
   - BattReceiver asks the server (action battAlert) which sends the WhatsApp message to the alert number. */
@CapacitorPlugin(name = "KsBatt")
public class KsBattPlugin extends Plugin {
  static final String PREFS = "ks_batt";
  static final String ACT_CHECK = "ks.batt.CHECK";

  static int flags() {
    int f = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= 23) f |= PendingIntent.FLAG_IMMUTABLE;
    return f;
  }

  static PendingIntent checkIntent(Context c) {
    Intent i = new Intent(c, BattReceiver.class).setAction(ACT_CHECK);
    return PendingIntent.getBroadcast(c, 7410, i, flags());
  }

  /* next look at the battery (one-shot alarm that is allowed to run in Doze; every check sets the next one) */
  static void schedule(Context c, long delayMs) {
    try {
      AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
      long at = System.currentTimeMillis() + delayMs;
      if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, checkIntent(c));
      else am.set(AlarmManager.RTC_WAKEUP, at, checkIntent(c));
    } catch (Exception e) {}
  }

  static void stop(Context c) {
    try {
      AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
      am.cancel(checkIntent(c));
    } catch (Exception e) {}
  }

  static Intent batt(Context c) {
    return c.getApplicationContext().registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
  }

  static int percent(Intent b) {
    int level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
    int scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
    if (level < 0 || scale <= 0) return -1;
    return Math.round(level * 100f / scale);
  }

  static JSONObject postJson(String api, JSONObject body) throws Exception {
    HttpURLConnection h = (HttpURLConnection) new URL(api).openConnection();
    h.setRequestMethod("POST");
    h.setDoOutput(true);
    h.setConnectTimeout(8000);
    h.setReadTimeout(9000);
    h.setRequestProperty("Content-Type", "text/plain;charset=utf-8");
    OutputStream os = h.getOutputStream();
    os.write(body.toString().getBytes("UTF-8"));
    os.close();
    InputStream is = h.getResponseCode() >= 400 ? h.getErrorStream() : h.getInputStream();
    String txt = "";
    if (is != null) {
      Scanner sc = new Scanner(is, "UTF-8").useDelimiter("\\A");
      txt = sc.hasNext() ? sc.next() : "";
      sc.close();
    }
    return new JSONObject(txt);
  }

  /* true = the server accepted the alert (it is then not sent again) */
  static boolean post(SharedPreferences sp, String kind, int pct) {
    try {
      String api = sp.getString("api", ""), token = sp.getString("token", "");
      if (api.length() == 0 || token.length() == 0 || sp.getBoolean("authBad", false)) return false;
      JSONObject body = new JSONObject();
      body.put("action", "battAlert");
      body.put("token", token);
      body.put("kind", kind);
      body.put("level", pct);
      body.put("device", (Build.MANUFACTURER + " " + Build.MODEL).trim());
      JSONObject r = postJson(api, body);
      if (r.optBoolean("ok")) return true;
      String code = r.optString("code");
      if ("AUTH".equals(code) || "EXPIRED".equals(code)) sp.edit().putBoolean("authBad", true).apply();   // login expired: wait until the app is opened again
    } catch (Exception e) {}
    return false;
  }

  /* one look at the battery; sends what is due and sets the next look */
  static void check(Context c) {
    SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    if (!sp.getBoolean("on", false)) return;
    Intent b = batt(c);
    if (b == null) { schedule(c, 5 * 60 * 1000L); return; }
    int pct = percent(b);
    boolean plugged = b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0;
    boolean full = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1) == BatteryManager.BATTERY_STATUS_FULL || pct >= 100;
    boolean was = sp.getBoolean("plugged", false);
    SharedPreferences.Editor ed = sp.edit();
    if (plugged && !was) ed.putBoolean("plugged", true).putBoolean("pendPlug", true).putBoolean("sentFull", false);
    if (!plugged && was) ed.putBoolean("plugged", false).putBoolean("pendPlug", false).putBoolean("sentFull", false);
    ed.commit();
    if (!plugged) { schedule(c, 10 * 60 * 1000L); return; }
    if (sp.getBoolean("pendPlug", false) && post(sp, "plug", pct)) sp.edit().putBoolean("pendPlug", false).apply();
    if (full && !sp.getBoolean("sentFull", false) && post(sp, "full", pct)) sp.edit().putBoolean("sentFull", true).apply();
    schedule(c, 2 * 60 * 1000L);
  }

  @PluginMethod
  public void status(PluginCall call) {
    JSObject r = new JSObject();
    Context c = getContext();
    SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    r.put("on", sp.getBoolean("on", false));
    r.put("authBad", sp.getBoolean("authBad", false));
    Intent b = batt(c);
    if (b != null) {
      r.put("level", percent(b));
      r.put("charging", b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0);
    }
    call.resolve(r);
  }

  @PluginMethod
  public void set(PluginCall call) {
    try {
      Context c = getContext();
      SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
      boolean on = call.getBoolean("on", false);
      boolean wasOn = sp.getBoolean("on", false);
      SharedPreferences.Editor ed = sp.edit();
      ed.putBoolean("on", on);
      ed.putString("api", call.getString("api", ""));
      ed.putString("token", call.getString("token", ""));
      ed.putBoolean("authBad", false);
      if (on && !wasOn) {                                   // just turned on: already charging now = no "connected" message for it
        Intent b = batt(c);
        boolean plugged = b != null && b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0;
        ed.putBoolean("plugged", plugged).putBoolean("pendPlug", false).putBoolean("sentFull", false);
      }
      ed.commit();
      if (on) schedule(c, 5000L); else stop(c);
      call.resolve();
    } catch (Exception e) {
      call.reject("Could not set the battery alert: " + e.getMessage());
    }
  }

  /* charger plugged / unplugged, the periodic look, phone restarted, app updated */
  public static class BattReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(final Context c, final Intent in) {
      final PendingResult pr = goAsync();
      new Thread(new Runnable() {
        @Override
        public void run() {
          try {
            check(c);
          } catch (Exception e) {
          } finally {
            pr.finish();
          }
        }
      }).start();
    }
  }
}
