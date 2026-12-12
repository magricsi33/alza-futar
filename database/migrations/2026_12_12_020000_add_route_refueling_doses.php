<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

class AddRouteRefuelingDoses extends Migration
{
    public function up()
    {
        Schema::table('delivery_routes', function (Blueprint $table) {
            $table->unsignedSmallInteger('last_refueled_doses')->nullable();
            $table->unsignedInteger('last_refueled_workdays')->nullable();
            $table->decimal('last_refueled_liters', 14, 2)->nullable();
        });
    }

    public function down()
    {
        Schema::table('delivery_routes', function (Blueprint $table) {
            $table->dropColumn(['last_refueled_doses', 'last_refueled_workdays', 'last_refueled_liters']);
        });
    }
}
