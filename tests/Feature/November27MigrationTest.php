<?php

namespace Tests\Feature;

use App\Models\{DeliveryRoute, DeliveryAddress, Employee, Shift, Vehicle};
use App\Services\DispatchData;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class November27MigrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_month_boundary_schedule_preserves_history_and_matches_fresh_import()
    {
        $this->seed(\Database\Seeders\DispatchSeeder::class);
        $expected = app(DispatchData::class)->get();
        $source = json_decode(file_get_contents(database_path('data/2026-11-27-schedule.json')), true);
        $history = Shift::where('date', '<', '2026-11-30')->orderBy('id')->get()->toArray();
        $routes = DeliveryRoute::orderBy('id')->get()->toArray();
        $addresses = DeliveryAddress::orderBy('id')->get()->toArray();
        $vehicles = Vehicle::orderBy('id')->get()->toArray();
        $mag = Employee::where('slug', 'mag-richard')->firstOrFail();
        $changed = Shift::where('employee_id', $mag->id)->where('date', '2026-12-01')->firstOrFail();
        $changed->update(['status' => 'rest', 'delivery_route_id' => null, 'vehicle_id' => null]);
        $revision = $changed->revision;
        Shift::where('date', '2026-12-04')->delete();
        $bartos = Employee::where('slug', 'bartos-laszlo')->firstOrFail();
        Shift::create(['employee_id' => $bartos->id, 'date' => '2026-11-30', 'task' => 'Régi feladat']);
        $custom = Employee::create(['slug' => 'extra-person', 'name' => 'Külön munkatárs']);
        $customShift = Shift::create(['employee_id' => $custom->id, 'date' => '2026-12-01', 'task' => 'Egyedi feladat'])->fresh()->toArray();
        require_once database_path('migrations/2026_11_27_000000_update_november_december_schedule.php');
        $migration = new \UpdateNovemberDecemberSchedule;
        $migration->up();
        $actual = app(DispatchData::class)->get();
        $this->assertSame($expected['days'], $actual['days']);
        foreach ($source['people'] as $slug => $cells) {
            $person = collect($actual['people'])->firstWhere('id', $slug);
            $seeded = collect($expected['people'])->firstWhere('id', $slug);
            foreach ($cells as $index => $cell) {
                $day = array_search($source['days'][$index], $actual['days'], true);
                $this->assertSame(mb_strtoupper($cell), mb_strtoupper(preg_replace('/\s+/u', ' ', $person['cells'][$day])), $slug.' '.$source['days'][$index]);
                $this->assertSame($seeded['cells'][$day], $person['cells'][$day]);
            }
        }
        $this->assertSame($history, Shift::where('date', '<', '2026-11-30')->orderBy('id')->get()->toArray());
        $this->assertSame($routes, DeliveryRoute::orderBy('id')->get()->toArray());
        $this->assertSame($addresses, DeliveryAddress::orderBy('id')->get()->toArray());
        $this->assertSame($vehicles, Vehicle::orderBy('id')->get()->toArray());
        $this->assertSame($customShift, Shift::find($customShift['id'])->toArray());
        $this->assertSame($revision + 1, $changed->fresh()->revision);
        $this->assertDatabaseMissing('shifts', ['employee_id' => $bartos->id, 'date' => '2026-11-30']);
        $this->assertDatabaseHas('shifts', ['date' => '2026-12-04', 'employee_id' => Employee::where('slug', 'balla-laszlo')->value('id'), 'vehicle_id' => null, 'delivery_route_id' => DeliveryRoute::where('code', 'V')->value('id')]);
        $beforeRepeat = Shift::orderBy('id')->get()->toArray();
        $migration->up();
        $this->assertSame($beforeRepeat, Shift::orderBy('id')->get()->toArray());
    }
}
