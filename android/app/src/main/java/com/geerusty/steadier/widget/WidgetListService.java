package com.geerusty.steadier.widget;

import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import com.geerusty.steadier.R;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** The widget's rest-of-day list: gaps and bookings to the end of the day. */
public class WidgetListService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private List<WidgetRenderer.Row> rows = new ArrayList<>();

        Factory(Context context) { this.context = context; }

        @Override public void onCreate() {}
        @Override public void onDestroy() { rows = new ArrayList<>(); }

        @Override
        public void onDataSetChanged() {
            long now = System.currentTimeMillis();
            JSONObject snap = WidgetRenderer.usableSnapshot(context, now);
            rows = WidgetRenderer.rows(snap, WidgetRenderer.minuteOfDay(now));
        }

        @Override public int getCount() { return rows.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position >= rows.size()) return null;
            WidgetRenderer.Row row = rows.get(position);
            RemoteViews v;
            if (row.gap) {
                v = new RemoteViews(context.getPackageName(), R.layout.widget_gap);
                v.setTextViewText(R.id.gap_text, row.text);
                WidgetRenderer.chip(v, R.id.gap_chip, row.chip);
                v.setOnClickFillInIntent(R.id.gap_root, new Intent());
            } else {
                v = new RemoteViews(context.getPackageName(), R.layout.widget_item);
                v.setTextViewText(R.id.item_time, row.time);
                v.setTextViewText(R.id.item_length, row.length);
                v.setTextViewText(R.id.item_title, row.title);
                if (row.meta.isEmpty()) {
                    v.setViewVisibility(R.id.item_meta, View.GONE);
                } else {
                    v.setViewVisibility(R.id.item_meta, View.VISIBLE);
                    v.setTextViewText(R.id.item_meta, row.meta);
                }
                WidgetRenderer.chip(v, R.id.item_chip, row.chip);
                v.setOnClickFillInIntent(R.id.item_root, new Intent());
            }
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
