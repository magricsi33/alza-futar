<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

class CreateScheduleDayNotes extends Migration
{
    public function up()
    {
        Schema::create('schedule_day_notes', function (Blueprint $table) {
            $table->date('date')->primary();
            $table->text('note');
            $table->timestamps();
        });
    }

    public function down()
    {
        Schema::dropIfExists('schedule_day_notes');
    }
}
