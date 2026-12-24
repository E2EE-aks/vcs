package ks.metro;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.media.RingtoneManager;
import android.media.Ringtone;
import android.os.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;

/* Metro alert: foreground service screen band hone par bhi GPS dekhti hai aur destination se 500 m pehle vibrate karti hai. */
@CapacitorPlugin(name = "KsMetro")
public class KsMetroPlugin extends Plugin {
  static volatile String text = "";
  static volatile boolean running = false;

  @PluginMethod public void start(PluginCall call) {
    Context c = getContext();
    if (c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) { call.reject("PERM"); return; }
    Intent i = new Intent(c, MetroService.class).putExtra("path", call.getArray("path").toString());
    try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); call.resolve(); }
    catch (Exception e) { call.reject(e.getMessage()); }
  }
  @PluginMethod public void stop(PluginCall call) { getContext().stopService(new Intent(getContext(), MetroService.class)); call.resolve(); }
  @PluginMethod public void status(PluginCall call) { JSObject o = new JSObject(); o.put("running", running); o.put("text", text); call.resolve(o); }

  public static class MetroService extends Service implements LocationListener {
    static final int ID = 7711;
    JSONArray path; LocationManager lm; PowerManager.WakeLock wl; Ringtone tone; boolean rang; final java.util.HashSet<Integer> told = new java.util.HashSet<>();
    final Handler h = new Handler(Looper.getMainLooper());

    @Override public IBinder onBind(Intent i) { return null; }

    Notification note(String t, String ch) {
      NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
      Notification.Builder b;
      if (Build.VERSION.SDK_INT >= 26) {
        nm.createNotificationChannel(new NotificationChannel(ch, ch.equals("metro_alarm") ? "Metro alarm" : "Metro safar", ch.equals("metro_alarm") ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_LOW));
        b = new Notification.Builder(this, ch);
      } else b = new Notification.Builder(this);
      int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
      PendingIntent off = PendingIntent.getService(this, 1, new Intent(this, MetroService.class).setAction("stop"), f);
      return b.setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("🚇 Metro").setContentText(t).setStyle(new Notification.BigTextStyle().bigText(t))
        .setOngoing(true).setOnlyAlertOnce(true).addAction(android.R.drawable.ic_delete, "Stop", off).build();
    }
    void show(String t, String ch) { text = t; ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(ID, note(t, ch)); }

    @Override public int onStartCommand(Intent i, int flags, int startId) {
      if (i == null || "stop".equals(i.getAction())) { stopSelf(); return START_NOT_STICKY; }
      try {
        path = new JSONArray(i.getStringExtra("path")); rang = false; told.clear(); running = true; text = "Location dhoond rahe hain…";
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, note(text, "metro"), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(ID, note(text, "metro"));
        if (wl == null) { wl = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ks:metro"); wl.acquire(3 * 60 * 60 * 1000L); }
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        lm.removeUpdates(this);
        for (String p : new String[]{ LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER })
          if (lm.getAllProviders().contains(p)) lm.requestLocationUpdates(p, 3000, 0, this, Looper.getMainLooper());
        h.removeCallbacksAndMessages(null);
        h.postDelayed(this::stopSelf, 3 * 60 * 60 * 1000L);
      } catch (Exception e) { text = "Metro alert shuru nahi hua: " + e.getMessage(); stopSelf(); }
      return START_NOT_STICKY;
    }

    static double dist(double a, double b, double c, double d) { float[] r = new float[1]; Location.distanceBetween(a, b, c, d, r); return r[0]; }

    @Override public void onLocationChanged(Location l) {
      try {
        if (l.getAccuracy() > 300) return;
        double la = l.getLatitude(), lo = l.getLongitude(), best = 1e12; int next = 1, n = path.length();
        for (int i = 0; i + 1 < n; i++) {
          JSONArray a = path.getJSONArray(i), b = path.getJSONArray(i + 1);
          double ay = a.getDouble(1), ax = a.getDouble(2), k = Math.cos(Math.toRadians(ay)), x = (b.getDouble(2) - ax) * k, y = b.getDouble(1) - ay;
          double t = Math.max(0, Math.min(1, ((lo - ax) * k * x + (la - ay) * y) / (x * x + y * y)));
          double d = dist(la, lo, ay + t * y, ax + t * (b.getDouble(2) - ax));
          if (d < best) { best = d; next = i + 1; }
        }
        JSONArray end = path.getJSONArray(n - 1);
        double toEnd = dist(la, lo, end.getDouble(1), end.getDouble(2));
        if (rang) return;
        if (toEnd <= 500) { ring(end.getString(0)); return; }
        for (int i = 1; i < n - 1; i++) {
          JSONArray c = path.getJSONArray(i);
          if (c.optInt(3) != 1 || told.contains(i) || dist(la, lo, c.getDouble(1), c.getDouble(2)) > 500) continue;
          told.add(i);
          Vibrator vb = (Vibrator) getSystemService(VIBRATOR_SERVICE);
          long[] pt = { 0, 600, 300, 600, 300, 600 };
          if (Build.VERSION.SDK_INT >= 26) vb.vibrate(VibrationEffect.createWaveform(pt, -1), new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build()); else vb.vibrate(pt, -1);
          android.widget.Toast.makeText(this, "Interchange: " + c.getString(0) + " par utro", android.widget.Toast.LENGTH_LONG).show();
        }
        if (best > 2000) { show("Aap chune hue raaste se door ho. Start station check karo.", "metro"); return; }
        JSONArray s = path.getJSONArray(next);
        if (next < n - 1 && dist(la, lo, s.getDouble(1), s.getDouble(2)) < 150) s = path.getJSONArray(++next);
        double m = dist(la, lo, s.getDouble(1), s.getDouble(2));
        for (int j = next; j + 1 < n; j++) m += dist(path.getJSONArray(j).getDouble(1), path.getJSONArray(j).getDouble(2), path.getJSONArray(j + 1).getDouble(1), path.getJSONArray(j + 1).getDouble(2));
        show((n - next) + " station baaki · ~" + String.format(java.util.Locale.US, "%.1f", m / 1000) + " km\nAgla: " + s.getString(0) + "\nUtarna: " + end.getString(0), "metro");
      } catch (Exception ignored) {}
    }

    void ring(String name) {
      rang = true;
      ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(ID);
      show("🔔 " + name + " aane wala hai! Utarne ke liye taiyar ho jao", "metro_alarm");
      Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
      long[] p = { 0, 900, 400 };
      if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(p, 0), new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build());
      else v.vibrate(p, 0);
      try { tone = RingtoneManager.getRingtone(this, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)); tone.play(); } catch (Exception ignored) {}
      h.postDelayed(this::stopSelf, 60000);
    }

    @Override public void onDestroy() {
      running = false; h.removeCallbacksAndMessages(null);
      if (lm != null) lm.removeUpdates(this);
      ((Vibrator) getSystemService(VIBRATOR_SERVICE)).cancel();
      if (tone != null) tone.stop();
      if (wl != null && wl.isHeld()) wl.release();
      super.onDestroy();
    }
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}
    @Override public void onStatusChanged(String p, int s, Bundle b) {}
  }
}
