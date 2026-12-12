<?php

namespace Tests\Feature;

use App\Models\{DeliveryRoute, DeliveryAddress, Employee, Shift, Vehicle};
use App\Services\DispatchData;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class December12MigrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_december_update_preserves_history_and_includes_unassigned_coverage()
    {
        $this->seed(\Database\Seeders\DispatchSeeder::class);
        $expected = app(DispatchData::class)->get();
        $source = json_decode(file_get_contents(database_path('data/2026-12-12-schedule.json')), true);
        $history = Shift::where('date', '<', '2026-12-11')->orderBy('id')->get()->toArray();
        $routes = DeliveryRoute::orderBy('id')->get()->toArray();
        $addresses = DeliveryAddress::orderBy('id')->get()->toArray();
        $vehicles = Vehicle::where('plate', '!=', 'AEEM153')->orderBy('id')->get()->toArray();
        Vehicle::where('plate', 'AEEM153')->delete();
        \Illuminate\Support\Facades\DB::table('schedule_day_notes')->delete();
        \Illuminate\Support\Facades\DB::table('schedule_day_notes')->insert(['date' => '2026-12-10', 'note' => 'Korábbi jelzés']);
        $mag = Employee::where('slug', 'mag-richard')->firstOrFail();
        $changed = Shift::where('employee_id', $mag->id)->where('date', '2026-12-14')->firstOrFail();
        $changed->update(['status' => 'rest', 'delivery_route_id' => null, 'vehicle_id' => null]);
        $revision = $changed->revision;
        Shift::where('date', '2026-12-20')->delete();
        $bartos = Employee::where('slug', 'bartos-laszlo')->firstOrFail();
        Shift::create(['employee_id' => $bartos->id, 'date' => '2026-12-14', 'task' => 'Régi feladat']);
        $custom = Employee::create(['slug' => 'extra-person', 'name' => 'Külön munkatárs']);
        $customShift = Shift::create(['employee_id' => $custom->id, 'date' => '2026-12-14', 'task' => 'Egyedi feladat'])->fresh()->toArray();
        require_once database_path('migrations/2026_12_12_010000_update_december12_schedule.php');
        $migration = new \UpdateDecember12Schedule;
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
        $this->assertSame($history, Shift::where('date', '<', '2026-12-11')->orderBy('id')->get()->toArray());
        $this->assertSame($routes, DeliveryRoute::orderBy('id')->get()->toArray());
        $this->assertSame($addresses, DeliveryAddress::orderBy('id')->get()->toArray());
        $this->assertSame($vehicles, Vehicle::where('plate', '!=', 'AEEM153')->orderBy('id')->get()->toArray());
        $this->assertDatabaseHas('vehicles', ['plate' => 'AEEM153']);
        $this->assertSame(20, Employee::where('slug', '!=', 'extra-person')->count());
        foreach ($source['scheduleNotes'] as $date => $note) $this->assertSame($note, $actual['scheduleNotes'][$date]);
        $this->assertSame('Korábbi jelzés', $actual['scheduleNotes']['2026-12-10']);
        $this->getJson('/dispatch/data')->assertOk()->assertJsonPath('scheduleNotes.2026-12-13', 'MENTESÍTŐ');
        $this->withSession(['dispatch_admin' => true])->getJson('/admin/calendar/data?week=2026-12-14')
            ->assertOk()->assertJsonPath('scheduleNotes.2026-12-18', 'MENTESÍTŐ');
        $this->assertSame($customShift, Shift::find($customShift['id'])->toArray());
        $this->assertSame($revision + 1, $changed->fresh()->revision);
        $this->assertDatabaseMissing('shifts', ['employee_id' => $bartos->id, 'date' => '2026-12-14']);
        $this->assertDatabaseHas('shifts', ['date' => '2026-12-20', 'employee_id' => Employee::where('slug', 'csolle-daniel')->value('id'), 'vehicle_id' => null, 'delivery_route_id' => DeliveryRoute::where('code', 'V')->value('id')]);
        $beforeRepeat = Shift::orderBy('id')->get()->toArray();
        $notesBeforeRepeat = \Illuminate\Support\Facades\DB::table('schedule_day_notes')->orderBy('date')->get()->toJson();
        $migration->up();
        $this->assertSame($beforeRepeat, Shift::orderBy('id')->get()->toArray());
        $this->assertSame($notesBeforeRepeat, \Illuminate\Support\Facades\DB::table('schedule_day_notes')->orderBy('date')->get()->toJson());
    }
}
