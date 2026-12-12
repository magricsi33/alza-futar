<?php

namespace App\Http\Controllers;

use App\Models\{DeliveryRoute, Shift, Vehicle};
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class FuelController extends Controller
{
    public function show($code)
    {
        $route = DeliveryRoute::where('code', $code)->firstOrFail();
        return $this->details($route);
    }
    public function store(Request $request, $code)
    {
        $data = $request->validate([
            'date' => 'required|date_format:Y-m-d|before_or_equal:'.now('Europe/Budapest')->toDateString(),
            'vehicle_id' => 'nullable|integer|exists:vehicles,id',
            'doses' => 'sometimes|required|integer|min:1|max:365',
        ]);
        $route = DB::transaction(function () use ($code, $data) {
            $route = DeliveryRoute::where('code', $code)->lockForUpdate()->firstOrFail();
            $hasAllowance = (float) $route->fuel_liters > 0;
            if (!$route->last_refueled_at || $route->last_refueled_at < $data['date']
                || ($route->last_refueled_at === $data['date'] && isset($data['doses']) && $hasAllowance)) {
                $doses = $data['doses'] ?? 1;
                $route->update([
                    'last_refueled_at' => $data['date'],
                    'last_refueled_doses' => $hasAllowance ? $doses : null,
                    'last_refueled_workdays' => $hasAllowance ? $doses * max(1, $route->fuel_interval) : null,
                    'last_refueled_liters' => $hasAllowance ? round($doses * (float) $route->fuel_liters, 2) : null,
                ]);
            }
            if (!empty($data['vehicle_id'])) {
                $vehicle = Vehicle::lockForUpdate()->findOrFail($data['vehicle_id']);
                if (!$vehicle->last_refueled_at || $vehicle->last_refueled_at < $data['date']) $vehicle->update(['last_refueled_at' => $data['date']]);
            }
            return $route;
        });
        return $this->details($route);
    }

    private function details(DeliveryRoute $route)
    {
        $workdays = (int) $route->last_refueled_workdays;
        $due = null;
        if ($route->last_refueled_at && $workdays > 0) {
            // Refueling takes place after work, so usage starts on the next scheduled day.
            $shifts = Shift::where('status', 'work')->where('date', '>', $route->last_refueled_at)
                ->where(function ($query) use ($route) {
                    $query->where('delivery_route_id', $route->id);
                    if ($route->code === 'exempt') $query->orWhere('task', 'like', 'Mentesítő%');
                });
            $due = $shifts->select('date')->distinct()->orderBy('date')->offset($workdays - 1)->limit(1)->value('date');
        }

        return response()->json([
            'date' => $route->last_refueled_at,
            'doses' => $route->last_refueled_doses === null ? null : (int) $route->last_refueled_doses,
            'liters' => $route->last_refueled_liters === null ? null : (float) $route->last_refueled_liters,
            'workdays' => $workdays ?: null,
            'next_date' => $due,
        ])->header('Cache-Control', 'no-store, private');
    }
}
