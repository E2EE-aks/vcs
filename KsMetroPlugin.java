package ks.metro;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.os.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;

/* Metro alert: foreground service screen band hone par bhi GPS dekhti hai aur destination se 500 m pehle vibrate karti hai. */
@CapacitorPlugin(name = "KsMetro")
public class KsMetroPlugin extends Plugin {
  static volatile String text = "";
  static volatile boolean running = false;
  static volatile long arrivedAt = 0, speedAt = 0;
  static volatile float speed = -1;

  @PluginMethod public void start(PluginCall call) {
    Context c = getContext();
    if (c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) { call.reject("PERM"); return; }
    Intent i = new Intent(c, MetroService.class).putExtra("path", call.getArray("path").toString())
      .putExtra("wa", call.getBoolean("wa", false)).putExtra("api", call.getString("api", "")).putExtra("token", call.getString("token", "")).putExtra("num", call.getString("num", ""))
      .putExtra("num2", call.getString("num2", "")).putExtra("sleep", call.getBoolean("sleep", false));
    try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); call.resolve(); }
    catch (Exception e) { call.reject(e.getMessage()); }
  }
  @PluginMethod public void stop(PluginCall call) { getContext().stopService(new Intent(getContext(), MetroService.class)); call.resolve(); }
  @PluginMethod public void status(PluginCall call) { JSObject o = new JSObject(); o.put("running", running); o.put("speed", System.currentTimeMillis() - speedAt < 15000 ? speed : -1f); o.put("text", text); o.put("stoppedAt", getContext().getSharedPreferences("ks_metro", 0).getLong("stoppedAt", 0)); o.put("arrivedAt", getContext().getSharedPreferences("ks_metro", 0).getLong("arrivedAt", 0)); call.resolve(o); }

  public static class MetroService extends Service implements LocationListener {
    static final int ID = 7711;
    JSONArray path; LocationManager lm; PowerManager.WakeLock wl; boolean rang; final java.util.HashSet<Integer> told = new java.util.HashSet<>();
    final Handler h = new Handler(Looper.getMainLooper());
    double at; long fixAt; boolean begun; int prog, hits; boolean wa; String api = "", token = "", num = "", num2 = ""; boolean deep;

    /* GPS 45 second se gayab (underground): ~2 min per station, interchange par 5 min extra maan kar andaza */
    final Runnable guess = new Runnable() { @Override public void run() {
      try {
        long gap = System.currentTimeMillis() - fixAt;
        if (!rang && gap > 45000) {
          double p = at, left = gap / 1000.0; int n = path.length();
          while (left > 0 && p < n - 1) {
            int nx = (int) p + 1; double need = (nx - p) * 120;
            if (left < need) { p += left / 120; break; }
            left -= need; p = nx;
            if (nx < n - 1 && path.getJSONArray(nx).optInt(3) == 1) left -= 300;
          }
          for (int i = 1; i < n - 1; i++) if (path.getJSONArray(i).optInt(3) == 1 && p >= i - 0.5) change(i);
          if (p >= n - 1.5) ring(path.getJSONArray(n - 1).getString(0));
          else show("No GPS signal · estimate: ~" + (int) Math.ceil(n - 1 - p) + " stations left", "metro");
        }
      } catch (Exception ignored) {}
      if (!rang) h.postDelayed(this, 15000);
    } };

    /* 500 m before every station */
    final java.util.HashSet<Integer> near = new java.util.HashSet<>();
    void station(int i) throws Exception {
      if (near.contains(i)) return;
      near.add(i);
      int n = path.length();
      String title = "🚇 " + path.getJSONArray(i).getString(0) + " in 500 m";
      String t = i < n - 1 ? "⏭️ Next station: " + path.getJSONArray(i + 1).getString(0) + "\n📍 " + (n - 1 - i) + (n - 1 - i > 1 ? " stops" : " stop") + " to " + path.getJSONArray(n - 1).getString(0)
        : "🎯 This is your destination. Get ready to get off!";
      NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
      Notification.Builder b;
      if (Build.VERSION.SDK_INT >= 26) {
        nm.createNotificationChannel(new NotificationChannel("metro_station", "Station alerts", NotificationManager.IMPORTANCE_HIGH));
        b = new Notification.Builder(this, "metro_station");
      } else b = new Notification.Builder(this);
      nm.notify(ID + 2, b.setSmallIcon(android.R.drawable.ic_menu_mylocation).setColor(0xFF7C3AED).setContentTitle(title).setContentText(t.split("\n")[0]).setStyle(new Notification.BigTextStyle().bigText(t)).setAutoCancel(true).build());
    }

    /* interchange: bina aawaz ka notification (screen band par bhi dikhe) + vibration */
    void change(int i) throws Exception {
      if (told.contains(i)) return;
      told.add(i);
      JSONArray c = path.getJSONArray(i);
      String t = "🔁 " + c.getString(0) + " - get off here and take the " + c.optString(4) + " Line platform";
      NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
      Notification.Builder b;
      if (Build.VERSION.SDK_INT >= 26) {
        NotificationChannel nc = new NotificationChannel("metro_change", "Metro interchange", NotificationManager.IMPORTANCE_HIGH);
        nc.setSound(null, null); nm.createNotificationChannel(nc);
        b = new Notification.Builder(this, "metro_change");
      } else b = new Notification.Builder(this);
      nm.notify(ID + 1, b.setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("Change line").setContentText(t).setStyle(new Notification.BigTextStyle().bigText(t)).setAutoCancel(true).build());
      Vibrator vb = (Vibrator) getSystemService(VIBRATOR_SERVICE);
      long[] pt = { 0, 600, 300, 600, 300, 600 };
      if (Build.VERSION.SDK_INT >= 26) vb.vibrate(VibrationEffect.createWaveform(pt, -1), new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build()); else vb.vibrate(pt, -1);
    }

    void arrive() {
      arrivedAt = System.currentTimeMillis();
      getSharedPreferences("ks_metro", 0).edit().putLong("arrivedAt", arrivedAt).apply();
      if (!wa) return;
      new Thread(() -> {
        for (int tries = 0; tries < 4; tries++) {
        try {
          org.json.JSONObject o = new org.json.JSONObject().put("action", "metroTrip").put("kind", "arrive").put("token", token).put("num", num).put("num2", num2)
            .put("to", path.getJSONArray(path.length() - 1).getString(0)).put("from", path.getJSONArray(0).getString(0));
          java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(api).openConnection();
          c.setDoOutput(true); c.setConnectTimeout(20000); c.setReadTimeout(25000);
          c.setRequestProperty("Content-Type", "text/plain;charset=utf-8");
          try (java.io.OutputStream os = c.getOutputStream()) { os.write(o.toString().getBytes("UTF-8")); }
          if (c.getResponseCode() < 400) return;
        } catch (Exception ignored) {}
        try { Thread.sleep(12000); } catch (InterruptedException e) { return; }
        }
      }).start();
    }

    @Override public IBinder onBind(Intent i) { return null; }

    Notification note(String t, String ch) {
      NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
      Notification.Builder b;
      if (Build.VERSION.SDK_INT >= 26) {
        NotificationChannel nc = new NotificationChannel(ch, ch.startsWith("metro_alarm") ? "Metro alarm" : "Metro safar", ch.startsWith("metro_alarm") ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_LOW);
        nc.setSound(null, null); nm.createNotificationChannel(nc);
        b = new Notification.Builder(this, ch);
      } else b = new Notification.Builder(this);
      int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
      PendingIntent off = PendingIntent.getService(this, 1, new Intent(this, MetroService.class).setAction("stop"), f);
      return b.setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("🚇 Metro").setContentText(t).setStyle(new Notification.BigTextStyle().bigText(t))
        .setOngoing(true).setOnlyAlertOnce(true).addAction(android.R.drawable.ic_delete, "Stop", off).build();
    }
    void show(String t, String ch) { text = t; ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(ID, note(t, ch)); }

    @Override public int onStartCommand(Intent i, int flags, int startId) {
      if (i == null || "stop".equals(i.getAction())) {
        if (i != null) getSharedPreferences("ks_metro", 0).edit().putLong("stoppedAt", System.currentTimeMillis()).apply();
        stopSelf(); return START_NOT_STICKY; }
      try {
        path = new JSONArray(i.getStringExtra("path")); rang = false; told.clear(); near.clear(); running = true; text = "Finding your location…";
        wa = i.getBooleanExtra("wa", false); api = i.getStringExtra("api"); token = i.getStringExtra("token"); num = i.getStringExtra("num"); num2 = i.getStringExtra("num2"); deep = i.getBooleanExtra("sleep", false); at = 0; fixAt = System.currentTimeMillis(); begun = false; prog = 0; hits = 0;
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, note(text, "metro"), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(ID, note(text, "metro"));
        if (wl == null) { wl = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ks:metro"); wl.acquire(3 * 60 * 60 * 1000L); }
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        lm.removeUpdates(this);
        for (String p : new String[]{ LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER })
          if (lm.getAllProviders().contains(p)) lm.requestLocationUpdates(p, 3000, 0, this, Looper.getMainLooper());
        h.removeCallbacksAndMessages(null);
        h.postDelayed(this::stopSelf, 3 * 60 * 60 * 1000L);
        h.postDelayed(guess, 15000);
      } catch (Exception e) { text = "Metro alert could not start: " + e.getMessage(); stopSelf(); }
      return START_NOT_STICKY;
    }

    static double dist(double a, double b, double c, double d) { float[] r = new float[1]; Location.distanceBetween(a, b, c, d, r); return r[0]; }

    @Override public void onLocationChanged(Location l) {
      try {
        if (l.getAccuracy() > 300) return;
        if (l.hasSpeed()) { speed = l.getSpeed(); speedAt = System.currentTimeMillis(); }
        double la = l.getLatitude(), lo = l.getLongitude(), best = 1e12; int next = 1, n = path.length();
        for (int i = 0; i + 1 < n; i++) {
          JSONArray a = path.getJSONArray(i), b = path.getJSONArray(i + 1);
          double ay = a.getDouble(1), ax = a.getDouble(2), k = Math.cos(Math.toRadians(ay)), x = (b.getDouble(2) - ax) * k, y = b.getDouble(1) - ay;
          double t = Math.max(0, Math.min(1, ((lo - ax) * k * x + (la - ay) * y) / (x * x + y * y)));
          double d = dist(la, lo, ay + t * y, ax + t * (b.getDouble(2) - ax));
          if (d < best) { best = d; next = i + 1; }
        }
        if (rang) return;
        if (!begun) {
          JSONArray f = path.getJSONArray(0);
          if (dist(la, lo, f.getDouble(1), f.getDouble(2)) <= 700 || (next == 1 && best <= 500)) begun = true;
          else { fixAt = System.currentTimeMillis(); show("GPS shows you are away from " + f.getString(0) + ". Tracking starts when you get there.", "metro"); return; }
        }
        if (best <= 2000) {
          int cand = next - 1;
          if (cand > prog + 1) { if (++hits >= 3) { prog = cand; hits = 0; } }
          else { hits = 0; if (cand > prog) prog = cand; }
          at = prog; fixAt = System.currentTimeMillis();
        }
        next = prog + 1;
        JSONArray end = path.getJSONArray(n - 1);
        double toEnd = dist(la, lo, end.getDouble(1), end.getDouble(2));
        if (rang) return;
        if (prog + 1 < n) { JSONArray u = path.getJSONArray(prog + 1); if (dist(la, lo, u.getDouble(1), u.getDouble(2)) <= 500) station(prog + 1); }
        if (toEnd <= 500 && prog >= n - 2) { ring(end.getString(0)); return; }
        for (int i = 1; i < n - 1; i++) {
          JSONArray c = path.getJSONArray(i);
          if (c.optInt(3) != 1 || told.contains(i) || dist(la, lo, c.getDouble(1), c.getDouble(2)) > 500) continue;
          change(i);
        }
        if (best > 2000) { show("You are off the selected route. Check the start station.", "metro"); return; }
        JSONArray s = path.getJSONArray(next);
        if (next < n - 1 && dist(la, lo, s.getDouble(1), s.getDouble(2)) < 150) { s = path.getJSONArray(++next); prog = next - 1; }
        double m = dist(la, lo, s.getDouble(1), s.getDouble(2));
        for (int j = next; j + 1 < n; j++) m += dist(path.getJSONArray(j).getDouble(1), path.getJSONArray(j).getDouble(2), path.getJSONArray(j + 1).getDouble(1), path.getJSONArray(j + 1).getDouble(2));
        show((n - next) + " stations left · ~" + String.format(java.util.Locale.US, "%.1f", m / 1000) + " km\nNext: " + s.getString(0) + "\nGet off at: " + end.getString(0), "metro");
      } catch (Exception ignored) {}
    }

    void ring(String name) {
      rang = true;
      arrive();
      ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(ID);
      show("🔔 " + name + " is coming up! Get ready to get off", "metro_alarm_v2");
      Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
      /* neend mode: har jhatka pehle se lamba, 5 minute tak (ya Stop / tap tak) */
      long[] p = deep ? new long[]{ 0, 500, 300, 900, 300, 1400, 300, 2000, 300, 2800, 400 } : new long[]{ 0, 900, 400 };
      if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(p, deep ? p.length - 4 : 0), new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build());
      else v.vibrate(p, 0);
      h.postDelayed(this::stopSelf, deep ? 5 * 60000 : 60000);
    }

    @Override public void onDestroy() {
      running = false; h.removeCallbacksAndMessages(null);
      if (lm != null) lm.removeUpdates(this);
      ((Vibrator) getSystemService(VIBRATOR_SERVICE)).cancel();
      if (wl != null && wl.isHeld()) wl.release();
      super.onDestroy();
    }
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}
    @Override public void onStatusChanged(String p, int s, Bundle b) {}
  }
}
